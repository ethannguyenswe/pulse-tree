// The plugin's worker: loads the project tree for the panel and opens workspaces when a row is
// pressed. Orca transpiles this file when it loads; there is no build step.
import type { OrcaWorkerApi } from 'orca/worker'
import './protocol'
import { changesIn, createChild, deleteWorktree, installedAgents, markRead } from './actions'
import { watchAcks } from './acks'
import type { Target } from './worktrees'
import { loadEnvironment, loadTree, openRemote } from './source'

function isTarget(value: unknown): value is Target {
  if (typeof value !== 'object' || value === null) return false
  const { workspaceId, identityKey, name, path } = value as Record<string, unknown>
  return typeof workspaceId === 'string' && workspaceId.length > 0 && (identityKey === null || typeof identityKey === 'string') && typeof name === 'string' && typeof path === 'string'
}

/** More than this at once is not a triage list; refuse it rather than start thousands of processes. */
const MAX_MARK_READ = 1000

const isHost = (value: unknown): value is string | null => value === null || typeof value === 'string'

let stopWatching: (() => void) | null = null

/**
 * Viewing an agent pane in Orca turns its Done into Idle, and Orca fires no event for it: watch its profile state
 * and tell the panel. Idempotent, so a panel can call it again to keep the worker (and the watcher) running.
 */
function ensureWatching(orca: OrcaWorkerApi): boolean {
  if (stopWatching) return true
  stopWatching = watchAcks(orca, () => {
    orca.log('Orca acknowledged or reopened an agent pane; refreshing Done')
    orca.panels.post('acks.changed', {})
  })
  return true
}

export function deactivate(): void {
  stopWatching?.()
  stopWatching = null
}

export default function activate(orca: OrcaWorkerApi): void {
  ensureWatching(orca)
  orca.panels.handle('acks.watch', () => ({ watching: ensureWatching(orca) }))

  orca.panels.handle('tree.load', () => loadTree(orca))

  orca.panels.handle('tree.remote', async ({ hostId }) => {
    if (typeof hostId !== 'string' || hostId.length === 0) throw new Error('hostId is required')
    return { node: await loadEnvironment(orca, hostId) }
  })

  orca.panels.handle('tree.open', async ({ workspaceId, hostId, identityKey }) => {
    if (typeof workspaceId !== 'string' || workspaceId.length === 0) throw new Error('workspaceId is required')
    if (typeof hostId === 'string') {
      const where = await openRemote(orca, hostId, workspaceId, identityKey ?? null)
      if (where !== null) return { opened: true, remote: where === 'server' }
    }
    await orca.host.call('workspace.open', { workspaceId })
    return { opened: true, remote: false }
  })

  orca.panels.handle('agents.list', async ({ hostId, parent }) => {
    if (!isHost(hostId) || !isTarget({ ...parent, name: '', path: '' })) throw new Error('hostId and parent are required')
    return { agents: await installedAgents(hostId, parent) }
  })

  orca.panels.handle('worktree.changes', ({ hostId, path }) => {
    if (!isHost(hostId) || typeof path !== 'string' || path.length === 0) throw new Error('hostId and path are required')
    return changesIn(hostId, path)
  })

  orca.panels.handle('worktree.createChild', async ({ hostId, repoId, parent, name, agent, prompt }) => {
    if (!isHost(hostId) || typeof repoId !== 'string' || repoId.length === 0 || !isTarget(parent) || typeof name !== 'string' || (agent !== null && typeof agent !== 'string') || typeof prompt !== 'string') {
      throw new Error('hostId, repoId, parent, name, agent and prompt are required')
    }
    orca.log(`creating ${name} under ${parent.name}`)
    return createChild(hostId, { repoId, parent, name, agent, prompt })
  })

  orca.panels.handle('worktree.delete', async ({ hostId, target, choice, children, descendants }) => {
    const choiceOk = typeof choice === 'object' && choice !== null && ['only', 'all', 'detach'].includes(choice.mode) && typeof choice.force === 'boolean'
    if (!isHost(hostId) || !isTarget(target) || !choiceOk || !Array.isArray(children) || !children.every(isTarget) || !Array.isArray(descendants) || !descendants.every(isTarget)) {
      throw new Error('hostId, target, choice, children and descendants are required')
    }
    orca.log(`deleting ${target.name} (${choice.mode}${choice.force ? ', forced' : ''})`)
    return deleteWorktree(hostId, target, choice, { children, descendants })
  })

  orca.panels.handle('worktree.markRead', async ({ hostId, targets }) => {
    if (!isHost(hostId) || !Array.isArray(targets) || targets.length > MAX_MARK_READ || !targets.every(isTarget)) {
      throw new Error('hostId and up to 1000 targets are required')
    }
    orca.log(`marking ${targets.length} worktrees seen`)
    return markRead(hostId, targets)
  })

  orca.panels.handle('sidebar.toggle', async () => {
    await orca.host.call('commands.run', { action: 'sidebar.left.toggle' })
    return { ran: true }
  })
}
