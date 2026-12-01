# Glossary

**Host**: A machine running Orca whose worktrees Pulse Tree shows. One of: the local machine, an SSH target, or a paired Orca server (an "environment"). A host is online or offline.
_Avoid_: machine, server (except when naming the paired-server kind), runtime

**Worktree**: One openable row in the tree: a Git worktree or a plain folder inside a project, living on exactly one Host. The unit that carries an Agent status.
_Avoid_: workspace (except when referring to Orca's own API names)

**Project**: A Git repository or plain folder Orca knows, holding one or more Worktrees.
_Avoid_: repo (in user-facing text)

**Agent session**: One coding agent (Claude, Codex, …) running in a Worktree on its Host, with a terminal or chat the user can watch and prompt. A Worktree holds zero or more Agent sessions. Opening a Worktree in Pulse Tree means showing its Agent sessions in this Orca window, wherever the Host is.
_Avoid_: worker (Orca's left panel label, and the orchestration term), agent (alone, when the running session is meant)

**Agent status**: What a Worktree's Agent sessions need from the user, taken from its most urgent one. Exactly one of Needs you, Working, Done, Idle.

**Needs you**: An Agent session in the Worktree is blocked on the user: Orca itself says it is waiting for the user: `blocked` or `waiting` (a permission prompt, a question). A failed or interrupted session is not Needs you, as in Orca. The only status shown in amber.
_Avoid_: blocked, waiting, attention

**Working**: An agent in the Worktree is running.

**Done**: An Agent session in the Worktree finished and the user has not viewed its pane since, as Orca's Agent Dashboard counts it (the per-pane acknowledgement, not the Worktree's unread mark). Viewing that session in Orca turns it Idle.

**Idle**: No agent is running or waiting, and nothing finished is unseen.

**Last-known status**: The Agent status an offline Host's Worktree had when the Host was last reachable. Shown muted; never counted as Needs you.

**Status filter**: The user's choice of which Agent statuses the tree shows. The only way the tree hides Worktrees by status; nothing collapses or expands on its own because of status.

**Host scope**: A temporary view of one Host's Worktrees with chosen Agent statuses, entered from that Host's status counts. It replaces the Status filter while open and is never stored. Its Worktrees are listed flat, most recent status change first, and a Worktree listed once stays listed (muted if its status stopped matching) until the scope is left.
_Avoid_: host filter, focus mode
