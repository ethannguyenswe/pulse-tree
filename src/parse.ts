// Validates what the `orca` CLI and the plugin host answer. Both are outside this plugin, so every
// field is checked before use and a malformed entry is dropped instead of breaking the tree.
import type { HostInfo, RepoInfo, WorktreeInfo, WorktreeStatus } from './types'

type Json = Record<string, unknown>

/** The host id Orca gives this machine's own worktrees. */
export const LOCAL_HOST = 'local'

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function bool(value: unknown): boolean {
  return value === true
}

/** The `result` of a `--json` CLI answer, or null when it is not a successful one. */
export function cliResult(stdout: string): Json | null {
  try {
    const parsed: unknown = JSON.parse(stdout)
    if (!isObject(parsed) || parsed.ok !== true || !isObject(parsed.result)) return null
    return parsed.result
  } catch {
    return null
  }
}

export function parseRepo(value: unknown): RepoInfo | null {
  if (!isObject(value)) return null
  const id = str(value.id)
  const path = str(value.path)
  if (!id || !path) return null
  return {
    id,
    path,
    name: str(value.displayName) ?? path.split(/[\\/]/).pop() ?? path,
    kind: value.kind === 'folder' ? 'folder' : 'git'
  }
}

export function parseCliWorktree(value: unknown): WorktreeInfo | null {
  if (!isObject(value)) return null
  const id = str(value.id)
  const repoId = str(value.repoId)
  const path = str(value.path)
  if (!id || !repoId || !path) return null
  return {
    id,
    repoId,
    path,
    name: str(value.displayName) ?? str(value.branch) ?? path,
    branch: str(value.branch),
    isMain: bool(value.isMainWorktree),
    parentId: str(value.parentWorktreeId),
    unread: bool(value.isUnread),
    pinned: bool(value.isPinned),
    archived: bool(value.isArchived),
    hostId: str(value.hostId) ?? LOCAL_HOST,
    identityKey: isObject(value.identity) ? str(value.identity.key) : null,
    status: null,
    statusSince: null
  }
}

// ---------------------------------------------------------------- hosts

/**
 * The muted text beside a paired server's name: `server`, plus its address when that is not the name already shown.
 * `orca host list` names a server by its address and gives no other, so today this is `server`.
 */
export function serverDetail(name: string, address: string | null): string {
  return address !== null && address !== name ? `server · ${address}` : 'server'
}

/** One entry of `orca host list --json`; null when it is not a machine this panel understands. */
export function parseHost(value: unknown): HostInfo | null {
  if (!isObject(value)) return null
  const id = str(value.id)
  if (!id) return null
  if (value.kind === 'local') {
    return { id, name: str(value.machineName) ?? str(value.name) ?? id, kind: 'local', online: true, detail: 'local', lastSeenAt: null }
  }
  const name = str(value.name) ?? id
  if (value.kind === 'ssh') return { id, name, kind: 'ssh', online: value.connected === true, detail: 'ssh', lastSeenAt: null }
  // A paired server counts as online until a fetch from it fails or its status says otherwise.
  if (value.kind === 'environment') return { id, name, kind: 'environment', online: true, detail: serverDetail(name, str(value.address)), lastSeenAt: null }
  return null
}

/** The machines of an `orca host list --json` answer, or null when the answer is not a successful one. */
export function parseHosts(stdout: string): HostInfo[] | null {
  const result = cliResult(stdout)
  if (!result || !Array.isArray(result.hosts)) return null
  return parseList(result.hosts, parseHost)
}

/**
 * Whether `orca status --environment <id> --json` says the paired server is connected: true when its
 * runtime is reachable and connected, false when it says otherwise, null when the answer is unusable.
 */
export function parseConnection(stdout: string): boolean | null {
  const result = cliResult(stdout)
  const runtime = result && isObject(result.runtime) ? result.runtime : null
  if (!runtime) return null
  if (runtime.reachable === false) return false
  const state = str(runtime.connectionState)
  if (state !== null) return state === 'connected' && runtime.reachable !== false
  return runtime.reachable === true ? true : null
}

export function parseList<T>(value: unknown, parse: (item: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return []
  return value.map(parse).filter((item): item is T => item !== null)
}

/** One entry of the host's `workspace.list`. Its ids look like `<projectId>::<path>`. */
export interface HostWorkspace {
  readonly id: string
  readonly name: string
  readonly path: string
  readonly branch: string | null
  readonly kind: 'worktree' | 'folder'
}

export function parseHostWorkspace(value: unknown): HostWorkspace | null {
  if (!isObject(value)) return null
  const id = str(value.id)
  const path = str(value.path)
  if (!id || !path) return null
  return {
    id,
    path,
    name: str(value.name) ?? path,
    branch: str(value.branch),
    kind: value.kind === 'folder' ? 'folder' : 'worktree'
  }
}

const ID_SEPARATOR = '::'

function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

/**
 * Rebuilds projects from the host's workspace list alone, for when the CLI cannot be run. The
 * project's own folder is taken to be the shortest workspace path; lineage and unread state are
 * not available this way.
 */
export function fromHostWorkspaces(workspaces: readonly HostWorkspace[]): {
  repos: RepoInfo[]
  worktrees: WorktreeInfo[]
} {
  const byRepo = new Map<string, HostWorkspace[]>()
  for (const workspace of workspaces) {
    const cut = workspace.id.indexOf(ID_SEPARATOR)
    const repoId = cut > 0 ? workspace.id.slice(0, cut) : workspace.id
    byRepo.set(repoId, [...(byRepo.get(repoId) ?? []), workspace])
  }
  const repos: RepoInfo[] = []
  const worktrees: WorktreeInfo[] = []
  for (const [repoId, members] of byRepo) {
    const root = [...members].sort((a, b) => a.path.length - b.path.length)[0]
    repos.push({ id: repoId, path: root.path, name: basename(root.path), kind: root.kind === 'folder' ? 'folder' : 'git' })
    for (const member of members) {
      worktrees.push({
        id: member.id,
        repoId,
        path: member.path,
        name: member.name,
        branch: member.branch,
        isMain: member === root,
        parentId: null,
        unread: false,
        pinned: false,
        archived: false,
        hostId: LOCAL_HOST,
        identityKey: null,
        status: null,
        statusSince: null
      })
    }
  }
  return { repos, worktrees }
}

// ---------------------------------------------------------------- agent status

/** One agent (or subagent) of a worktree, as `orca worktree ps` reports it. */
export interface AgentReport {
  readonly state: string | null
  /** When it entered `state` (ms). */
  readonly since: number | null
  /** When Orca last heard from it (ms); null when the answer does not say. A subagent takes its parent's. */
  readonly updatedAt: number | null
  /** Whether a structured chat owns it: Orca then never lets it go stale. */
  readonly hostOwned: boolean
  /** The pane that runs it (`<tabId>:<leafId>`), the key of Orca's acknowledgement; null for a subagent. */
  readonly paneKey: string | null
  /** When it entered `state` by its own top-level clock (ms): what Orca compares with the acknowledgement. */
  readonly startedAt: number | null
  /** True for an agent of its own pane, false for a subagent. Only these can be unseen. */
  readonly topLevel: boolean
}

/** What `orca worktree ps` knows about one worktree. */
export interface StatusReport {
  /** Orca's own roll-up (`working`, `permission`, `failed`, `active`, ...). */
  readonly rollup: string | null
  readonly unread: boolean
  readonly lastActivityAt: number | null
  readonly agents: readonly AgentReport[]
}

function time(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

interface Freshness {
  readonly updatedAt: number | null
  readonly hostOwned: boolean
}

function parseAgent(value: unknown, inherited: Freshness | null): AgentReport | null {
  if (!isObject(value)) return null
  const state = str(value.state)
  // The main agent's own clock is the time the agent entered its state; the top-level one can be older.
  const main = isObject(value.mainAgent) ? value.mainAgent : null
  const since =
    (main && main.state === state ? time(main.stateStartedAt) : null) ?? time(value.stateStartedAt) ?? time(value.updatedAt)
  // A subagent row carries no clock of its own: it is as fresh as the agent that runs it.
  const fresh = inherited ?? { updatedAt: time(value.updatedAt), hostOwned: bool(value.structuredHostOwned) }
  const top = inherited === null
  return {
    state,
    since,
    updatedAt: fresh.updatedAt,
    hostOwned: fresh.hostOwned,
    paneKey: top ? str(value.paneKey) : null,
    startedAt: top ? time(value.stateStartedAt) : null,
    topLevel: top
  }
}

/** The agents of a `ps` row, subagents included; entries that are not objects are dropped. */
function parseAgents(value: unknown, parent: Freshness | null = null): AgentReport[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    const agent = parseAgent(entry, parent)
    if (!agent) return []
    const subagents = isObject(entry) ? parseAgents(entry.subagents, agent) : []
    return [agent, ...subagents]
  })
}

/** One row of `orca worktree ps --json`, keyed by the worktree id `worktree list` uses. */
export function parseStatusRow(value: unknown): { id: string; report: StatusReport } | null {
  if (!isObject(value)) return null
  const id = str(value.worktreeId)
  if (!id) return null
  return {
    id,
    report: {
      rollup: str(value.sidebarStatus) ?? str(value.status),
      unread: bool(value.unread),
      lastActivityAt: time(value.lastActivityAt),
      agents: parseAgents(value.agents)
    }
  }
}

/** How long after its last word Orca still counts a running agent (`D = 30 min` in its main process). */
const LIVE_MS = 30 * 60_000

/**
 * Orca's own test for an agent that counts in a worktree's roll-up: not `done`, and either owned by a
 * structured chat or heard from within the last 30 minutes. A `working` agent (monitoring included) that has
 * gone quiet for longer leaves the worktree `active`, as does a stale `blocked` one. An agent whose answer has
 * no timestamp cannot be shown to be stale, so it counts.
 */
function isLive(agent: AgentReport, now: number): boolean {
  if (agent.state === 'done') return false
  return agent.hostOwned || agent.updatedAt === null || now - agent.updatedAt <= LIVE_MS
}

/**
 * What Orca itself treats as waiting for the user: an agent `blocked` or `waiting` (its Agent Dashboard's
 * `attention` bucket) and the roll-up `permission` those produce. `failed` and `interrupted` are drawn by its
 * sidebar as a red and a grey dot, not as attention, and an agent the user stopped with Esc is `done` with
 * `interrupted: true`, so none of them count here.
 */
const NEEDS_STATES = new Set(['blocked', 'waiting', 'permission'])

function needsYou(report: StatusReport, live: readonly AgentReport[]): boolean {
  return (
    (report.rollup !== null && NEEDS_STATES.has(report.rollup)) ||
    live.some((agent) => agent.state !== null && NEEDS_STATES.has(agent.state))
  )
}

function earliest(times: readonly (number | null)[]): number | null {
  const known = times.filter((value): value is number => value !== null)
  return known.length > 0 ? Math.min(...known) : null
}

/** When Orca last saw each agent pane (ms), by pane key: `ui.acknowledgedAgentsByPaneKey` in its profile state. */
export type Acks = ReadonlyMap<string, number>

/** A paired server's panes are keyed `web-terminal-<paneKey>` in the acknowledgement map. */
const REMOTE_PANE_PREFIX = 'web-terminal-'

/**
 * The acknowledgement map from the JSON object Orca stores, or null when the text is not one. Entries that are
 * not a positive number are dropped.
 */
export function parseAcks(text: string): Acks | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(parsed)) return null
  const acks = new Map<string, number>()
  for (const [key, value] of Object.entries(parsed)) {
    const at = time(value)
    if (at !== null) acks.set(key, at)
  }
  return acks
}

/** When the user last viewed a pane: a local one is keyed by its pane key, a paired server's with the prefix. */
export function ackedAt(acks: Acks, paneKey: string): number {
  return Math.max(acks.get(paneKey) ?? 0, acks.get(REMOTE_PANE_PREFIX + paneKey) ?? 0)
}

/** Orca's `unseen`: a finished top-level agent whose pane was last viewed before it finished. */
function isUnseen(agent: AgentReport, acks: Acks): boolean {
  return agent.state === 'done' && agent.topLevel && agent.paneKey !== null && agent.startedAt !== null && ackedAt(acks, agent.paneKey) < agent.startedAt
}

/**
 * A worktree's status is its most urgent agent: needs > working > done > idle (docs/design/data-findings.md).
 * `done` is Orca's Agent Dashboard rule: a finished top-level agent whose pane the user has not viewed since it
 * finished (`acks`). Without the acknowledgements (`null`: Orca's state could not be read) it is a finished agent
 * in a worktree that is unread. `since` is when the winning agents entered that state, so the age shows how long a
 * worktree has waited; an idle one falls back to its last activity.
 */
export function mapStatus(
  report: StatusReport,
  now: number = Date.now(),
  acks: Acks | null = null
): { status: WorktreeStatus; since: number | null } {
  const live = report.agents.filter((agent) => isLive(agent, now))
  const inState = (match: (agent: AgentReport) => boolean): number | null => earliest(live.filter(match).map((a) => a.since))
  if (needsYou(report, live)) {
    const since = inState((agent) => agent.state !== null && NEEDS_STATES.has(agent.state))
    return { status: 'needs', since: since ?? report.lastActivityAt }
  }
  // Orca's dashboard files a live `monitoring` agent (`workingMode`) under working too.
  if (report.rollup === 'working' || report.rollup === 'monitoring' || live.some((agent) => agent.state === 'working')) {
    return { status: 'working', since: inState((agent) => agent.state === 'working') ?? report.lastActivityAt }
  }
  const unseen = acks
    ? report.agents.filter((agent) => isUnseen(agent, acks))
    : report.unread
      ? report.agents.filter((agent) => agent.state === 'done')
      : []
  if (unseen.length > 0) {
    return { status: 'done', since: earliest(unseen.map((agent) => agent.since)) ?? report.lastActivityAt }
  }
  const latest = Math.max(0, ...report.agents.map((agent) => agent.since ?? 0))
  return { status: 'idle', since: latest > 0 ? latest : report.lastActivityAt }
}

/** The worktrees with the status `orca worktree ps` reports; one without a row there is idle. */
export function withStatus(
  worktrees: readonly WorktreeInfo[],
  reports: ReadonlyMap<string, StatusReport>,
  now: number = Date.now(),
  acks: Acks | null = null
): WorktreeInfo[] {
  return worktrees.map((worktree) => {
    const report = reports.get(worktree.id)
    const { status, since } = report ? mapStatus(report, now, acks) : { status: 'idle' as const, since: null }
    return { ...worktree, status, statusSince: since }
  })
}

// ---------------------------------------------------------------- opening a session here

/** One pane of an Agent session (a chat or a terminal) that this window can be asked to reveal. */
export interface SessionPane {
  readonly tabId: string
  readonly leafId: string
}

/** A pane key is `<tabId>:<leafId>`; the leaf is a UUID, so the last colon splits it. */
export function splitPaneKey(paneKey: unknown): SessionPane | null {
  if (typeof paneKey !== 'string') return null
  const cut = paneKey.lastIndexOf(':')
  return cut > 0 && cut < paneKey.length - 1 ? { tabId: paneKey.slice(0, cut), leafId: paneKey.slice(cut + 1) } : null
}

const LIVE_AGENT_STATES = new Set(['working', 'blocked', 'waiting'])

/**
 * The Agent session to show when a worktree of a paired server is opened: the pane of its most recently
 * active agent, one that is working or waiting before a finished one (from the worktree's `ps` row), else
 * the terminal that wrote last (from `terminal list`). Null when the worktree has neither.
 */
export function pickSessionPane(psRow: unknown, terminals: unknown): SessionPane | null {
  const agents = (isObject(psRow) && Array.isArray(psRow.agents) ? psRow.agents : [])
    .filter(isObject)
    .map((agent) => ({
      pane: splitPaneKey(agent.paneKey),
      live: typeof agent.state === 'string' && LIVE_AGENT_STATES.has(agent.state),
      at: time(agent.updatedAt) ?? 0
    }))
    .filter((agent): agent is { pane: SessionPane; live: boolean; at: number } => agent.pane !== null)
    .sort((a, b) => Number(b.live) - Number(a.live) || b.at - a.at)
  if (agents.length > 0) return agents[0].pane
  const panes = (Array.isArray(terminals) ? terminals : [])
    .filter(isObject)
    .flatMap((terminal) => {
      const tabId = str(terminal.tabId)
      const leafId = str(terminal.leafId)
      return tabId && leafId ? [{ pane: { tabId, leafId }, at: time(terminal.lastOutputAt) ?? 0 }] : []
    })
    .sort((a, b) => b.at - a.at)
  return panes.length > 0 ? panes[0].pane : null
}
