import { assert, test } from 'orca/testing'
import { mapStatus, parseCliWorktree, parseConnection, parseHosts, parseStatusRow, pickSessionPane, splitPaneKey, withStatus, type AgentReport, type StatusReport } from './parse'

const NOW = 1_800_000_000_000

function agent(state: string | null, since: number | null = NOW - 60_000): AgentReport {
  return { state, since, updatedAt: null, hostOwned: false }
}

function report(agents: AgentReport[], fields: Partial<StatusReport> = {}): StatusReport {
  return { rollup: 'active', unread: false, lastActivityAt: null, agents, ...fields }
}

test('only what Orca says is waiting for the user means needs you: blocked, waiting, permission', () => {
  for (const state of ['blocked', 'waiting', 'permission']) {
    assert.equal(mapStatus(report([agent(state)])).status, 'needs')
  }
  assert.equal(mapStatus(report([], { rollup: 'permission' })).status, 'needs')
})

test('failed and interrupted are not needs you: Orca draws them as a red and a grey dot, not as attention', () => {
  for (const state of ['failed', 'interrupted']) {
    assert.equal(mapStatus(report([agent(state)])).status, 'idle')
    assert.equal(mapStatus(report([], { rollup: state })).status, 'idle')
  }
  assert.equal(mapStatus(report([agent('done')], { rollup: 'failed', unread: true })).status, 'done')
})

test('a worktree whose only agent was cancelled with Esc is idle, as Orca shows it active', () => {
  // The shape `orca worktree ps` gave for "Open knowledge command" on a paired server.
  const read = (unread: boolean) =>
    parseStatusRow({
      worktreeId: 'r::/p',
      status: 'active',
      sidebarStatus: 'active',
      unread,
      lastActivityAt: 1794029555613,
      agents: [
        {
          state: 'done',
          interrupted: true,
          stateStartedAt: 1794029555603,
          mainAgent: { state: 'done', outcome: 'cancellation', stateStartedAt: 1794029555603 }
        }
      ]
    })
  const idle = read(false)
  if (!idle) throw new Error('row did not parse')
  assert.deepEqual(mapStatus(idle.report), { status: 'idle', since: 1794029555603 })
  const unseen = read(true)
  if (!unseen) throw new Error('row did not parse')
  assert.equal(mapStatus(unseen.report).status, 'done')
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

test('a working or monitoring roll-up counts even when no agent row says so', () => {
  assert.equal(mapStatus(report([], { rollup: 'working' })).status, 'working')
  assert.equal(mapStatus(report([], { rollup: 'monitoring' })).status, 'working')
})

/** The `ps` row of p3-http on a paired server: a monitoring agent last heard from ~5 hours ago, roll-up `active`. */
function monitoringRow(updatedAt: number, extra: Record<string, unknown> = {}): StatusReport {
  const row = parseStatusRow({
    worktreeId: 'r::/p3-http',
    status: 'active',
    sidebarStatus: 'active',
    unread: false,
    lastActivityAt: 1796085078169,
    agents: [
      {
        state: 'working',
        workingMode: 'monitoring',
        stateStartedAt: 1796065694251,
        updatedAt,
        interrupted: false,
        hasLivePty: true,
        programStatus: { state: 'done', observedAt: 1796074403136 },
        mainAgent: { state: 'done', stateStartedAt: 1796074402686 },
        ...extra
      }
    ]
  })
  if (!row) throw new Error('row did not parse')
  return row.report
}

test('a monitoring agent that Orca has not heard from for over 30 minutes leaves the worktree idle, as Orca shows it active', () => {
  const updatedAt = 1796077671989
  const stale = mapStatus(monitoringRow(updatedAt), updatedAt + 293 * 60_000)
  assert.equal(stale.status, 'idle')
  assert.equal(mapStatus(monitoringRow(updatedAt), updatedAt + 31 * 60_000).status, 'idle')
})

test('a live monitoring agent is working, as Orca\'s dashboard files it', () => {
  const updatedAt = 1796077671989
  assert.deepEqual(mapStatus(monitoringRow(updatedAt), updatedAt + 29 * 60_000), { status: 'working', since: 1796065694251 })
  // A structured chat owns the agent, so it never goes stale.
  assert.equal(mapStatus(monitoringRow(updatedAt, { structuredHostOwned: true }), updatedAt + 293 * 60_000).status, 'working')
})

test('a stale blocked agent is not needs you, and a subagent is as fresh as its parent', () => {
  const stale = { ...agent('blocked'), updatedAt: NOW - 40 * 60_000 }
  assert.equal(mapStatus(report([stale]), NOW).status, 'idle')
  assert.equal(mapStatus(report([{ ...stale, updatedAt: NOW - 5 * 60_000 }]), NOW).status, 'needs')
  const parsed = parseStatusRow({
    worktreeId: 'r::/p',
    agents: [{ state: 'working', updatedAt: NOW - 40 * 60_000, subagents: [{ state: 'blocked', stateStartedAt: 1 }] }]
  })
  if (!parsed) throw new Error('row did not parse')
  assert.equal(mapStatus(parsed.report, NOW).status, 'idle')
})

test('unconfirmed, active, inactive and no agents are all idle', () => {
  for (const rollup of ['unconfirmed', 'active', 'inactive']) {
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
        { state: 'working', since: 20, updatedAt: null, hostOwned: false },
        { state: 'blocked', since: 30, updatedAt: null, hostOwned: false },
        { state: 'done', since: 1, updatedAt: 2, hostOwned: false }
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

// ---------------------------------------------------------------- hosts

const HOST_LIST = JSON.stringify({
  ok: true,
  result: {
    hosts: [
      { kind: 'local', name: 'this machine', id: 'local', machineName: 'PhuongNT MBP', platform: 'darwin' },
      { kind: 'ssh', name: 'github-personal', id: 'ssh-1', connected: false },
      { kind: 'ssh', name: 'build-01', id: 'ssh-2', connected: true },
      { kind: 'environment', name: '172.16.1.30', id: 'env-1', selector: '--environment 172.16.1.30' },
      { kind: 'mystery', id: 'x' },
      { kind: 'ssh', connected: true },
      'junk'
    ]
  }
})

test('a host list gives local, ssh and paired-server hosts, with the detail the row shows', () => {
  assert.deepEqual(parseHosts(HOST_LIST), [
    { id: 'local', name: 'PhuongNT MBP', kind: 'local', online: true, detail: 'local', lastSeenAt: null },
    { id: 'ssh-1', name: 'github-personal', kind: 'ssh', online: false, detail: 'ssh', lastSeenAt: null },
    { id: 'ssh-2', name: 'build-01', kind: 'ssh', online: true, detail: 'ssh', lastSeenAt: null },
    { id: 'env-1', name: '172.16.1.30', kind: 'environment', online: true, detail: 'server · 172.16.1.30', lastSeenAt: null }
  ])
})

test('an SSH host is online only when it says connected, and bad host lists give null', () => {
  const only = parseHosts(JSON.stringify({ ok: true, result: { hosts: [{ kind: 'ssh', id: 's', name: 's' }] } }))
  assert.equal(only?.[0].online, false)
  assert.equal(parseHosts('not json'), null)
  assert.equal(parseHosts(JSON.stringify({ ok: false })), null)
  assert.equal(parseHosts(JSON.stringify({ ok: true, result: {} })), null)
})

function runtime(fields: Record<string, unknown>): string {
  return JSON.stringify({ ok: true, result: { runtime: fields } })
}

test('a paired server is connected only when its status says reachable and connected', () => {
  assert.equal(parseConnection(runtime({ state: 'ready', reachable: true, connectionState: 'connected' })), true)
  assert.equal(parseConnection(runtime({ state: 'ready', reachable: true, connectionState: 'reconnecting' })), false)
  assert.equal(parseConnection(runtime({ reachable: false, connectionState: 'connected' })), false)
  assert.equal(parseConnection(runtime({ reachable: true })), true)
  assert.equal(parseConnection(runtime({})), null)
  assert.equal(parseConnection('nope'), null)
  assert.equal(parseConnection(JSON.stringify({ ok: false })), null)
})

test('a worktree carries its host and the identity a paired server opens it by', () => {
  const row = { id: 'r::/p', repoId: 'r', path: '/p', hostId: 'ssh-2', identity: { key: 'wt2:local:abc' } }
  assert.equal(parseCliWorktree(row)?.hostId, 'ssh-2')
  assert.equal(parseCliWorktree(row)?.identityKey, 'wt2:local:abc')
  const bare = parseCliWorktree({ id: 'r::/p', repoId: 'r', path: '/p' })
  assert.equal(bare?.hostId, 'local')
  assert.equal(bare?.identityKey, null)
})

// ---------------------------------------------------------------- opening a session here

test('a pane key splits at its last colon into the tab and the leaf', () => {
  assert.deepEqual(splitPaneKey('structured-agent-session-claude_3a13:122d54f4-1639'), {
    tabId: 'structured-agent-session-claude_3a13',
    leafId: '122d54f4-1639'
  })
  assert.deepEqual(splitPaneKey('a:b:c'), { tabId: 'a:b', leafId: 'c' })
  for (const bad of ['nocolon', ':leaf', 'tab:', '', null, 7]) assert.equal(splitPaneKey(bad), null)
})

test('the session to show is the pane of the live, then latest, agent; else the terminal that wrote last', () => {
  const row = {
    agents: [
      { state: 'done', paneKey: 't1:l1', updatedAt: 900 },
      { state: 'working', paneKey: 't2:l2', updatedAt: 100 },
      { state: 'working', paneKey: 't3:l3', updatedAt: 500 },
      { state: 'blocked', paneKey: 'no-pane-key', updatedAt: 999 }
    ]
  }
  assert.deepEqual(pickSessionPane(row, []), { tabId: 't3', leafId: 'l3' })
  assert.deepEqual(pickSessionPane({ agents: [{ state: 'done', paneKey: 't1:l1', updatedAt: 900 }, { state: 'done', paneKey: 't9:l9', updatedAt: 950 }] }, []), { tabId: 't9', leafId: 'l9' })
  const terminals = [
    { tabId: 'a', leafId: 'x', lastOutputAt: null },
    { tabId: 'b', leafId: 'y', lastOutputAt: 40 },
    { tabId: 'c' },
    'junk'
  ]
  assert.deepEqual(pickSessionPane({ agents: [] }, terminals), { tabId: 'b', leafId: 'y' })
  assert.deepEqual(pickSessionPane(null, terminals), { tabId: 'b', leafId: 'y' })
  assert.equal(pickSessionPane({ agents: [] }, []), null)
  assert.equal(pickSessionPane(undefined, undefined), null)
})
