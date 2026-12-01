// What the worktree menu runs: `orca worktree create` and `rm` (and `set --no-parent`), the uncommitted-changes check and
// the agent list. The arguments come from worktrees.ts; this file only starts the processes and hands back the CLI's own message.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { routeTo } from './source'
import {
  cliFailure,
  cliOutcome,
  countChanges,
  createArgs,
  deleteSteps,
  forceReason,
  mapLimit,
  markReadArgs,
  parseAgents,
  parseCreated,
  reach,
  selectorOf,
  type AgentChoice,
  type Changes,
  type CreateOutcome,
  type CreateInput,
  type DeleteChoice,
  type DeleteOutcome,
  type MarkReadOutcome,
  type Target
} from './worktrees'

// A panel request may take 120 s at most, so no single command is allowed to outlast that.
const REMOVE_TIMEOUT_MS = 100_000
const CREATE_TIMEOUT_MS = 110_000
const QUERY_TIMEOUT_MS = 15_000
const GIT_TIMEOUT_MS = 10_000
/** Mark all seen asks for this many worktrees at once: quick, and gentle on a paired server. */
const MARK_READ_PARALLEL = 4
const CLI_MAX_BUFFER = 32 * 1024 * 1024

interface Ran {
  readonly ok: boolean
  readonly stdout: string
  readonly stderr: string
}

/** Runs the CLI with `--json` and keeps stdout and stderr even when it exits non-zero: the message is in them. */
function run(cli: string, args: readonly string[], timeout: number): Promise<Ran> {
  return new Promise((resolve) => {
    execFile(cli, [...args, '--json'], { timeout, maxBuffer: CLI_MAX_BUFFER }, (error, stdout, stderr) => {
      const timedOut = error !== null && 'killed' in error && error.killed === true
      resolve({ ok: error === null, stdout, stderr: timedOut ? `${stderr}\nthe orca command timed out` : stderr })
    })
  })
}

/** The CLI's `result`, or its error message. */
async function runResult(cli: string, args: readonly string[], timeout: number): Promise<{ result: Record<string, unknown> } | { message: string }> {
  const ran = await run(cli, args, timeout)
  const result = cliOutcome(ran.stdout)
  if (ran.ok && result) return { result }
  return { message: cliFailure(ran.stdout, ran.stderr) }
}

/** Runs a delete step by step; stops at the first failure and returns the CLI's message for it. */
export async function deleteWorktree(
  hostId: string | null,
  target: Target,
  choice: DeleteChoice,
  below: { readonly children: readonly Target[]; readonly descendants: readonly Target[] }
): Promise<DeleteOutcome> {
  const { cli, environment } = routeTo(hostId)
  for (const args of deleteSteps(target, choice, below, environment)) {
    const outcome = await runResult(cli, args, REMOVE_TIMEOUT_MS)
    if ('message' in outcome) {
      return { ok: false, stage: args[1] === 'set' ? 'detach' : 'delete', message: outcome.message, forceable: forceReason(outcome.message) !== null }
    }
  }
  return { ok: true }
}

/** `orca worktree set --read` for each worktree, a few at a time; says which ones the CLI refused, in its own words. */
export async function markRead(hostId: string | null, targets: readonly Target[]): Promise<MarkReadOutcome> {
  const { cli, environment } = routeTo(hostId)
  const answers = await mapLimit(targets, MARK_READ_PARALLEL, async (target) => ({ target, outcome: await runResult(cli, markReadArgs(target, environment), QUERY_TIMEOUT_MS) }))
  return {
    total: targets.length,
    failed: answers.flatMap(({ target, outcome }) => ('message' in outcome ? [{ name: target.name, message: outcome.message }] : []))
  }
}

/** Creates a child worktree (starting the agent, if one is chosen) and says what it is called, so it can be opened. */
export async function createChild(hostId: string | null, input: Omit<CreateInput, 'environment'>): Promise<CreateOutcome> {
  const { cli, environment } = routeTo(hostId)
  const outcome = await runResult(cli, createArgs({ ...input, environment }), CREATE_TIMEOUT_MS)
  if ('message' in outcome) return { ok: false, message: outcome.message }
  const created = parseCreated(outcome.result)
  return created ? { ok: true, ...created } : { ok: false, message: 'Orca created the worktree but did not say which one' }
}

/** The agents Orca can start where this worktree runs (its SSH host, or its paired server). */
export async function installedAgents(hostId: string | null, parent: Pick<Target, 'workspaceId' | 'identityKey'>): Promise<AgentChoice[]> {
  const { cli, environment } = routeTo(hostId)
  // `--worktree` asks where that worktree runs its agents; without it the host's own list is the answer.
  const where = await runResult(cli, ['agent', 'installed', '--worktree', selectorOf(parent), ...reach(environment)], QUERY_TIMEOUT_MS)
  if (!('message' in where)) return parseAgents(where.result)
  const host = await runResult(cli, ['agent', 'installed', ...reach(environment)], QUERY_TIMEOUT_MS)
  return 'message' in host ? [] : parseAgents(host.result)
}

/**
 * The uncommitted changes `git status` lists in a worktree on THIS machine. The CLI reports no dirtiness, and the
 * path of an SSH or paired-server worktree is not on this disk, so those are "unavailable"; Git's own refusal
 * (and the Force delete that follows) covers them.
 */
export function changesIn(hostId: string | null, path: string): Promise<Changes> {
  const unavailable: Changes = { state: 'unavailable', count: 0 }
  let local: boolean
  try {
    local = routeTo(hostId).kind === 'local'
  } catch {
    local = false
  }
  if (!local || !existsSync(path)) return Promise.resolve(unavailable)
  return new Promise((resolve) => {
    execFile('git', ['-C', path, 'status', '--porcelain'], { timeout: GIT_TIMEOUT_MS, maxBuffer: CLI_MAX_BUFFER }, (error, stdout) => {
      if (error) return resolve(unavailable)
      const count = countChanges(stdout)
      resolve({ state: count > 0 ? 'dirty' : 'clean', count })
    })
  })
}
