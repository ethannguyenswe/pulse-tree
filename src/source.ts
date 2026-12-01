// Loads Orca's projects and workspaces. The `orca` CLI gives the full picture (project names,
// child worktrees, unread marks); the plugin host's `workspace.list` is the fallback when the CLI
// cannot be found or fails.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import {
  LOCAL_HOST,
  cliResult,
  fromHostWorkspaces,
  parseCliWorktree,
  parseConnection,
  parseHostWorkspace,
  parseHosts,
  parseList,
  parseRepo,
  parseStatusRow,
  pickSessionPane,
  withStatus,
  type StatusReport
} from './parse'
import { readAcks } from './acks'
import { resolveHost, splitByHost, tagHost, type HostData, type Snapshot } from './hosts'
import { buildHostTree, compareHosts, hostNode } from './tree'
import type { HostInfo, ProjectTree, TreeNode } from './types'

const CLI_TIMEOUT_MS = 15_000
/** A paired server that does not answer in this long is offline; it must never hold up the others. */
const REMOTE_TIMEOUT_MS = 8_000
const LOCAL_REVEAL_TIMEOUT_MS = 20_000
const CLI_MAX_BUFFER = 32 * 1024 * 1024
const MAC_APP_CLI = '/Applications/Orca.app/Contents/Resources/bin/orca'

/** Where the `orca` CLI may live: next to this Orca's executable, the default install, then PATH. */
export function cliCandidates(execPath: string): string[] {
  const appMarker = '.app/Contents/'
  const cut = execPath.indexOf(appMarker)
  const fromApp = cut >= 0 ? join(execPath.slice(0, cut + appMarker.length), 'Resources', 'bin', 'orca') : null
  const candidates = [fromApp, MAC_APP_CLI].filter((path): path is string => path !== null && existsSync(path))
  return [...new Set([...candidates, 'orca'])]
}

function runCli(cli: string, args: readonly string[], timeout: number = CLI_TIMEOUT_MS): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cli, [...args, '--json'], { timeout, maxBuffer: CLI_MAX_BUFFER }, (error, stdout) => {
      if (error) reject(error)
      else resolve(stdout)
    })
  })
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The CLI flag pair that points a command at a paired server; none for this machine and its SSH targets. */
function reach(environment: string | null): string[] {
  return environment === null ? [] : ['--environment', environment]
}

/**
 * Agent status per worktree from `orca worktree ps`: one call, every worktree, with each agent's state,
 * when it began, and the unread mark. (`orca agent list` lacks the start time.)
 * Null when it cannot be read, so the tree still loads and the panel hides its status controls.
 */
async function loadStatus(
  cli: string,
  orca: OrcaWorkerApi,
  environment: string | null,
  timeout: number
): Promise<Map<string, StatusReport> | null> {
  try {
    const result = cliResult(await runCli(cli, ['worktree', 'ps', '--limit', '1000', ...reach(environment)], timeout))
    if (!result) throw new Error('answered without a result')
    const reports = new Map<string, StatusReport>()
    for (const row of parseList(result.worktrees, parseStatusRow)) reports.set(row.id, row.report)
    return reports
  } catch (error: unknown) {
    orca.log(`agent status unavailable${environment ? ` on ${environment}` : ''}: ${errorText(error)}`)
    return null
  }
}

/** Projects and worktrees of this machine (with its SSH targets), or of one paired server. */
async function loadData(cli: string, orca: OrcaWorkerApi, environment: string | null, timeout: number): Promise<HostData> {
  const where = reach(environment)
  const [repoOut, worktreeOut, reports, acks] = await Promise.all([
    runCli(cli, ['repo', 'list', ...where], timeout),
    runCli(cli, ['worktree', 'list', ...where], timeout),
    loadStatus(cli, orca, environment, timeout),
    readAcks(orca)
  ])
  const repoResult = cliResult(repoOut)
  const worktreeResult = cliResult(worktreeOut)
  if (!repoResult || !worktreeResult) throw new Error(`${cli} answered without a result`)
  const worktrees = parseList(worktreeResult.worktrees, parseCliWorktree)
  return {
    repos: parseList(repoResult.repos, parseRepo),
    worktrees: reports ? withStatus(worktrees, reports, Date.now(), acks) : worktrees,
    hasStatus: reports !== null
  }
}

async function loadFromHost(orca: OrcaWorkerApi): Promise<HostData> {
  const answer: unknown = await orca.host.call('workspace.list', {})
  const list = typeof answer === 'object' && answer !== null ? (answer as { workspaces?: unknown }).workspaces : null
  return { ...fromHostWorkspaces(parseList(list, parseHostWorkspace)), hasStatus: false }
}

/** The machines Orca lists; just this one when the CLI cannot say. */
async function loadHosts(cli: string, orca: OrcaWorkerApi): Promise<HostInfo[]> {
  try {
    const hosts = parseHosts(await runCli(cli, ['host', 'list']))
    if (hosts && hosts.some((host) => host.kind === 'local')) return hosts
    throw new Error('answered without a local machine')
  } catch (error: unknown) {
    orca.log(`host list unavailable: ${errorText(error)}`)
    return [{ id: LOCAL_HOST, name: 'this machine', kind: 'local', online: true, detail: 'local', lastSeenAt: null }]
  }
}

// What the worker remembers between calls: the last answer of every host that gave one (so an
// unreachable host keeps its last-known status), the row last built for each paired server, and
// what the last host list said.
const snapshots = new Map<string, Snapshot>()
const environmentNodes = new Map<string, TreeNode>()
let knownHosts: readonly HostInfo[] = []
let workingCli: string | null = null

/**
 * A paired server's host row and worktrees, fetched now. A server that does not answer (or says it is not
 * connected) is offline and keeps its last answer. It has its own timeout, so it never delays another host.
 */
export async function loadEnvironment(orca: OrcaWorkerApi, hostId: string, now: number = Date.now()): Promise<TreeNode> {
  const host = knownHosts.find((candidate) => candidate.id === hostId && candidate.kind === 'environment')
  if (!host || !workingCli) throw new Error(`${hostId} is not a known paired server`)
  const cli = workingCli
  const [data, connected] = await Promise.all([
    loadData(cli, orca, host.id, REMOTE_TIMEOUT_MS).then(
      (value): HostData => ({ ...value, worktrees: tagHost(value.worktrees, host.id) }),
      (error: unknown) => {
        orca.log(`${host.name} did not answer: ${errorText(error)}`)
        return null
      }
    ),
    runCli(cli, ['status', ...reach(host.id)], REMOTE_TIMEOUT_MS).then(parseConnection, () => null)
  ])
  // An answer proves the server is reachable; `status` can overrule that only by saying it is not connected.
  const online = data !== null && connected !== false
  const { view, snapshot } = resolveHost({ ...host, online }, data, snapshots.get(host.id) ?? null, now)
  if (snapshot) snapshots.set(host.id, snapshot)
  const node = hostNode({ host: view.host, ...view.data }, null)
  environmentNodes.set(host.id, node)
  return node
}

async function findCli(orca: OrcaWorkerApi): Promise<{ cli: string; hosts: HostInfo[]; local: HostData } | null> {
  const candidates = [...(workingCli ? [workingCli] : []), ...cliCandidates(process.execPath)]
  for (const cli of [...new Set(candidates)]) {
    try {
      const [hosts, local] = await Promise.all([loadHosts(cli, orca), loadData(cli, orca, null, CLI_TIMEOUT_MS)])
      workingCli = cli
      return { cli, hosts, local }
    } catch (error: unknown) {
      orca.log(`orca CLI at ${cli} failed: ${errorText(error)}`)
    }
  }
  return null
}

/**
 * This machine and its SSH targets, plus every paired server already fetched. A paired server that was
 * not fetched yet arrives through `loadEnvironment`, so a slow one never delays the rest.
 */
export async function loadTree(orca: OrcaWorkerApi, now: number = Date.now()): Promise<ProjectTree> {
  const home = homedir() || null
  const found = await findCli(orca)
  if (!found) {
    const data = await loadFromHost(orca)
    const host: HostInfo = { id: LOCAL_HOST, name: 'this machine', kind: 'local', online: true, detail: 'local', lastSeenAt: now }
    return { nodes: buildHostTree([{ host, ...data }], home), hosts: [host], source: 'host', hasStatus: false, loadedAt: now }
  }
  const { hosts, local } = found
  knownHosts = hosts
  const listed = new Set(hosts.map((host) => host.id))
  for (const id of [...snapshots.keys()]) if (!listed.has(id)) snapshots.delete(id)
  for (const id of [...environmentNodes.keys()]) if (!listed.has(id)) environmentNodes.delete(id)

  const split = splitByHost(
    hosts.filter((host) => host.kind !== 'environment'),
    local.repos,
    local.worktrees
  )
  const contents = split.hosts.map((host) => {
    const { view, snapshot } = resolveHost(host, split.parts.get(host.id) ?? null, snapshots.get(host.id) ?? null, now)
    // Only an SSH target is remembered here (this machine is always reachable): while it is disconnected its last answer stands.
    if (snapshot && host.kind === 'ssh') snapshots.set(host.id, snapshot)
    return { host: view.host, ...view.data }
  })
  const nodes = [...buildHostTree(contents, home), ...environmentNodes.values()].sort(compareHosts)
  const hasStatus = contents.some((content) => content.hasStatus) || [...snapshots.values()].some((snapshot) => snapshot.hasStatus)
  return { nodes, hosts, source: 'cli', hasStatus, loadedAt: now }
}

/**
 * How to reach a host with the CLI: the working executable, and the `--environment` value for a paired server
 * (none for this machine and its SSH targets). Throws when no CLI was found yet.
 */
export function routeTo(hostId: string | null): { readonly cli: string; readonly environment: string | null; readonly kind: HostInfo['kind'] | null } {
  if (!workingCli) throw new Error('the orca CLI was not found')
  const host = hostId === null ? undefined : knownHosts.find((candidate) => candidate.id === hostId)
  return { cli: workingCli, environment: host?.kind === 'environment' ? host.id : null, kind: host?.kind ?? null }
}

/** Where Orca's own CLI keeps its runtime client, relative to `.app/Contents`; null outside a macOS app bundle. */
function clientPaths(cli: string): { electron: string; client: string } | null {
  const marker = '.app/Contents/'
  const cut = cli.indexOf(marker)
  if (cut < 0) return null
  const contents = cli.slice(0, cut + marker.length - 1)
  const paths = {
    electron: join(contents, 'MacOS', 'Orca'),
    client: join(contents, 'Resources', 'app.asar.unpacked', 'out', 'cli', 'runtime', 'client.js')
  }
  return existsSync(paths.electron) && existsSync(paths.client) ? paths : null
}

// Runs inside Orca's own Node (ELECTRON_RUN_AS_NODE), exactly as the `orca` CLI does after a paired server
// did not confirm showing a terminal: it asks THIS machine's Orca window to reveal a pane of the server's
// worktree (`terminal.reveal`, which Orca only accepts from callers on this machine).
const REVEAL_SCRIPT = `
const { RuntimeClient } = require(process.env.PULSE_CLIENT)
const args = JSON.parse(process.env.PULSE_REVEAL)
new RuntimeClient(undefined, 15000, null, null).call('terminal.reveal', args).then(
  (answer) => process.stdout.write(JSON.stringify(answer)),
  (error) => { process.stderr.write(String((error && error.message) || error)); process.exit(1) }
)
`

function revealLocally(cli: string, args: Record<string, string>): Promise<boolean> {
  const paths = clientPaths(cli)
  if (!paths) return Promise.reject(new Error('this Orca install has no runtime client to ask'))
  return new Promise((resolve, reject) => {
    execFile(
      paths.electron,
      ['-e', REVEAL_SCRIPT],
      { timeout: LOCAL_REVEAL_TIMEOUT_MS, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PULSE_CLIENT: paths.client, PULSE_REVEAL: JSON.stringify(args) } },
      (error, stdout, stderr) => {
        if (error) return reject(new Error(stderr.trim() || errorText(error)))
        const reveal = cliResult(stdout)?.reveal
        resolve(typeof reveal === 'object' && reveal !== null && (reveal as { navigated?: unknown }).navigated === true)
      }
    )
  })
}

/**
 * Shows a worktree of a paired server in THIS window, attached to the server's live session, as clicking it
 * in Orca's own left sidebar does: it picks the pane of the worktree's agent (or its last-active terminal)
 * and asks this machine's Orca to reveal it under the server's host id (`runtime:<environment id>`).
 */
async function revealHere(cli: string, host: HostInfo, workspaceId: string, identityKey: string | null): Promise<boolean> {
  const ps = cliResult(await runCli(cli, ['worktree', 'ps', '--limit', '1000', ...reach(host.id)], REMOTE_TIMEOUT_MS))
  const row = Array.isArray(ps?.worktrees) ? ps.worktrees.find((entry: unknown) => typeof entry === 'object' && entry !== null && (entry as { worktreeId?: unknown }).worktreeId === workspaceId) : undefined
  let pane = pickSessionPane(row, [])
  if (!pane) {
    const listed = cliResult(await runCli(cli, ['terminal', 'list', '--worktree', identityKey ? `identity:${identityKey}` : `id:${workspaceId}`, ...reach(host.id)], REMOTE_TIMEOUT_MS))
    pane = pickSessionPane(null, listed?.terminals)
  }
  if (!pane) return false
  return revealLocally(cli, { worktreeId: workspaceId, tabId: pane.tabId, leafId: pane.leafId, executionHostId: `runtime:${encodeURIComponent(host.id)}` })
}

/**
 * Opens a worktree of a paired server. First in this window (`revealHere`); when that cannot be done (the
 * worktree has no session to show, or Orca refuses), it asks the server to open it in its own window, as `orca
 * worktree activate --environment <id> --worktree identity:<key>` does. Returns 'here', 'server', or null when the
 * host is not a paired server (open it here as usual); throws when the server refuses too.
 */
export async function openRemote(orca: OrcaWorkerApi, hostId: string, workspaceId: string, identityKey: string | null): Promise<'here' | 'server' | null> {
  const host = knownHosts.find((candidate) => candidate.id === hostId)
  if (!host || host.kind !== 'environment' || !workingCli) return null
  try {
    if (await revealHere(workingCli, host, workspaceId, identityKey)) return 'here'
    orca.log(`${host.name}: nothing to show in this window for ${workspaceId}`)
  } catch (error: unknown) {
    orca.log(`${host.name}: could not show ${workspaceId} in this window: ${errorText(error)}`)
  }
  if (!identityKey) throw new Error('the worktree has no identity to open it by')
  const answer = cliResult(await runCli(workingCli, ['worktree', 'activate', ...reach(host.id), '--worktree', `identity:${identityKey}`], REMOTE_TIMEOUT_MS))
  if (!answer) throw new Error(`${host.name} did not open the worktree`)
  return 'server'
}
