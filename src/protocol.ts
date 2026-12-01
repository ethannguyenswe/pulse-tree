// The panel <-> worker contract, declared once: the panel and src/worker.ts both read it.
import type { ProjectTree, TreeNode } from './types'

export {}

declare module 'orca' {
  interface PluginPanelEvents {
    /** The user viewed an agent pane in Orca (or marked it unread), so which agents are Done may have changed. */
    'acks.changed': Record<string, never>
  }
  interface PluginRequests {
    /** This machine and its SSH targets as a tree, plus the paired servers fetched so far. */
    'tree.load': { output: ProjectTree }
    /** Starts watching Orca's profile state for viewed agent panes if it is not, and keeps the worker from idling out. */
    'acks.watch': { output: { watching: boolean } }
    /** Fetches one paired server now: its host row and worktrees. It has no events, so the panel polls. */
    'tree.remote': { input: { hostId: string }; output: { node: TreeNode } }
    /**
     * Shows a workspace in Orca, as clicking it in the left sidebar does. A worktree of a paired server is shown
     * in this window, attached to the server's live session. Only when that fails does it ask the server to open
     * it in its own window, and `remote` says so.
     */
    'tree.open': {
      input: { workspaceId: string; hostId?: string; identityKey?: string | null }
      output: { opened: boolean; remote: boolean }
    }
    /** Shows or hides Orca's own left sidebar. */
    'sidebar.toggle': { output: { ran: boolean } }
  }
}
