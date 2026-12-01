// The panel <-> worker contract, declared once: the panel and src/worker.ts both read it.
import type { ProjectTree, TreeNode } from './types'
import type { AgentChoice, Changes, CreateOutcome, DeleteChoice, DeleteOutcome, MarkReadOutcome, Target } from './worktrees'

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
    /** The agents Orca can start where a worktree runs, for the New Child Worktree dialog. */
    'agents.list': { input: { hostId: string | null; parent: Pick<Target, 'workspaceId' | 'identityKey'> }; output: { agents: AgentChoice[] } }
    /** The uncommitted changes in a worktree on this machine, for the Delete dialog; "unavailable" for any other host. */
    'worktree.changes': { input: { hostId: string | null; path: string }; output: Changes }
    /** `orca worktree create --parent-worktree …`: a child of the given worktree, with an agent if one is chosen. */
    'worktree.createChild': {
      input: { hostId: string | null; repoId: string; parent: Target; name: string; agent: string | null; prompt: string }
      output: CreateOutcome
    }
    /** `orca worktree rm` (after `set --no-parent` on each child, when they are kept). Answers with the CLI's message on failure. */
    'worktree.delete': {
      input: { hostId: string | null; target: Target; choice: DeleteChoice; children: Target[]; descendants: Target[] }
      output: DeleteOutcome
    }
    /** `orca worktree set --read` for each worktree of one host (Host scope's Mark all seen). Answers with the CLI's message for each that failed. */
    'worktree.markRead': { input: { hostId: string | null; targets: Target[] }; output: MarkReadOutcome }
    /** Shows or hides Orca's own left sidebar. */
    'sidebar.toggle': { output: { ran: boolean } }
  }
}
