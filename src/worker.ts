// The plugin's worker: loads the project tree for the panel and opens workspaces when a row is
// pressed. Orca transpiles this file when it loads; there is no build step.
import type { OrcaWorkerApi } from 'orca/worker'
import './protocol'
import { loadEnvironment, loadTree, openRemote } from './source'

export default function activate(orca: OrcaWorkerApi): void {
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

  orca.panels.handle('sidebar.toggle', async () => {
    await orca.host.call('commands.run', { action: 'sidebar.left.toggle' })
    return { ran: true }
  })
}
