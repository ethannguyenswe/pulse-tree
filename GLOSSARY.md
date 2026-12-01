# Glossary

**Host**: A machine running Orca whose worktrees Pulse Tree shows. One of: the local machine, an SSH target, or a paired Orca server (an "environment"). A host is online or offline.
_Avoid_: machine, server (except when naming the paired-server kind), runtime

**Worktree**: One openable row in the tree: a Git worktree or a plain folder inside a project, living on exactly one Host. The unit that carries an Agent status.
_Avoid_: workspace (except when referring to Orca's own API names)

**Project**: A Git repository or plain folder Orca knows, holding one or more Worktrees.
_Avoid_: repo (in user-facing text)

**Agent status**: What a Worktree's agents need from the user, taken from its most urgent agent. Exactly one of Needs you, Working, Done, Idle.

**Needs you**: An agent in the Worktree is blocked on the user: Orca itself says it is waiting for the user: an agent `blocked` or `waiting` (a permission prompt, a question). A failed or interrupted agent is not Needs you, as in Orca. The only status shown in amber.
_Avoid_: blocked, waiting, attention

**Working**: An agent in the Worktree is running.

**Done**: An agent in the Worktree finished and the user has not looked at the Worktree since. Looking at it turns it Idle.

**Idle**: No agent is running or waiting, and nothing finished is unseen.

**Last-known status**: The Agent status an offline Host's Worktree had when the Host was last reachable. Shown muted; never counted as Needs you.

**Status filter**: The user's choice of which Agent statuses the tree shows. The only way the tree hides Worktrees by status; nothing collapses or expands on its own because of status.
