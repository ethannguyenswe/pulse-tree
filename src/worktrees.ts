// What the worktree menu does, as pure functions: which items show, the `orca` arguments each dialog
// choice turns into, how Orca's own rules read an error, and how a name is validated. The worker runs
// the commands; this file builds and reads them, so it is unit-tested without Orca.
import type { TreeNode } from './types'

/** The part of a row that names one worktree to the CLI. */
export interface Target {
  readonly workspaceId: string
  readonly identityKey: string | null
  readonly name: string
  readonly path: string
}

export function targetOf(node: TreeNode): Target | null {
  if (node.workspaceId === null) return null
  return { workspaceId: node.workspaceId, identityKey: node.identityKey, name: node.workspaceName ?? node.label, path: node.path }
}

/** `identity:<key>` when Orca gave the worktree an identity (stable, host-independent), else `id:<repoId>::<path>`. */
export function selectorOf(target: Pick<Target, 'workspaceId' | 'identityKey'>): string {
  return target.identityKey ? `identity:${target.identityKey}` : `id:${target.workspaceId}`
}

/** The flag pair that points a command at a paired server; none for this machine and its SSH targets. */
export function reach(environment: string | null): string[] {
  return environment === null ? [] : ['--environment', environment]
}

// ---------------------------------------------------------------- the menu

export type DeleteLabel = 'delete' | 'deleteWithDescendants' | 'deleting'

export interface MenuItems {
  /** "New Child Worktree…" is drawn at all. Orca hides it for folder workspaces and archived worktrees. */
  readonly newChild: boolean
  readonly delete: {
    readonly label: DeleteLabel
    readonly disabled: boolean
    /** Set when the item is disabled because the worktree is the project's primary one. */
    readonly primary: boolean
  }
}

export interface MenuContext {
  /** How many worktrees sit below this one, at any depth. */
  readonly descendants: number
  /** A delete of this worktree is running. */
  readonly pending: boolean
  /** An archived worktree has no New Child item. (The tree never lists one; kept so the rule is stated once.) */
  readonly archived?: boolean
}

/** The menu of a worktree row; null for a row that is not a worktree (hosts, folders, projects with several worktrees). */
export function menuItems(node: TreeNode, context: MenuContext): MenuItems | null {
  if (node.workspaceId === null || node.kind === 'host' || node.kind === 'empty') return null
  const label: DeleteLabel = context.pending ? 'deleting' : context.descendants > 0 ? 'deleteWithDescendants' : 'delete'
  return {
    newChild: !node.folder && node.repoId !== null && context.archived !== true,
    delete: { label, disabled: context.pending || node.primary, primary: node.primary }
  }
}

/** Every worktree below a node, children before their parent, so a delete can run in the order Git needs. */
export function descendantTargets(node: TreeNode): Target[] {
  return node.children.flatMap((child) => {
    const target = targetOf(child)
    return [...descendantTargets(child), ...(target ? [target] : [])]
  })
}

/** The worktrees directly below a node. */
export function childTargets(node: TreeNode): Target[] {
  return node.children.flatMap((child) => {
    const target = targetOf(child)
    return target ? [target] : []
  })
}

// ---------------------------------------------------------------- mark read

/** `orca worktree set --read`: what Orca's Mark Read does to one worktree. */
export function markReadArgs(target: Pick<Target, 'workspaceId' | 'identityKey'>, environment: string | null): string[] {
  return ['worktree', 'set', '--worktree', selectorOf(target), '--read', ...reach(environment)]
}

/** The answer to a Mark all seen: how many worktrees were asked, and the CLI's own message for each that failed. */
export interface MarkReadOutcome {
  readonly total: number
  readonly failed: readonly { readonly name: string; readonly message: string }[]
}

/** Runs `task` over `items` with at most `limit` running at once; the results keep the order of `items`. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const index = next
      next += 1
      results[index] = await task(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, lane))
  return results
}

// ---------------------------------------------------------------- delete

/** What the dialog asks for, when the worktree has children: delete them all, or detach and keep them. */
export type DeleteMode = 'only' | 'all' | 'detach'

export interface DeleteChoice {
  readonly mode: DeleteMode
  /** Git refused, and the user confirmed "Force delete". */
  readonly force: boolean
}

/** Which mode the dialog's controls mean: with no children it is a plain delete; else the checkbox picks. */
export function deleteMode(childCount: number, detach: boolean): DeleteMode {
  if (childCount === 0) return 'only'
  return detach ? 'detach' : 'all'
}

/** `orca worktree rm`: branches are deleted only when merged (`--delete-branch` keeps an unmerged one), as Orca's dialog says. */
export function removeArgs(target: Target, options: { force: boolean; environment: string | null }): string[] {
  return ['worktree', 'rm', '--worktree', selectorOf(target), ...(options.force ? ['--force'] : []), '--delete-branch', ...reach(options.environment)]
}

/** Makes a worktree top-level, so deleting its parent leaves it (and what it holds) alone. */
export function detachArgs(target: Target, environment: string | null): string[] {
  return ['worktree', 'set', '--worktree', selectorOf(target), '--no-parent', ...reach(environment)]
}

/**
 * The commands a Delete is, in order. "Delete all" removes the descendants deepest first and always forces,
 * as Orca's nested dialog warns ("including uncommitted changes"); "detach" first makes each direct child
 * top-level; a plain delete is one `rm`, forced only after Git refused.
 */
export function deleteSteps(
  target: Target,
  choice: DeleteChoice,
  below: { readonly children: readonly Target[]; readonly descendants: readonly Target[] },
  environment: string | null
): string[][] {
  if (choice.mode === 'all') {
    return [...below.descendants, target].map((one) => removeArgs(one, { force: true, environment }))
  }
  const detach = choice.mode === 'detach' ? below.children.map((child) => detachArgs(child, environment)) : []
  return [...detach, removeArgs(target, { force: choice.force, environment })]
}

export type DeleteOutcome =
  | { readonly ok: true }
  | {
      readonly ok: false
      /** The step that failed: making a child top-level (the parent was not deleted), or the removal itself. */
      readonly stage: 'detach' | 'delete'
      readonly message: string
      /** Orca's own reading of the refusal: "Force delete" would work. */
      readonly forceable: boolean
    }

// Orca's own reading of a failed delete (its renderer's `removal` module): which refusals "Force delete" can overrule.
const GIT_STATUS_LINE = /Failed to delete worktree at [^\n]*\.\s*(?:(?:[MADRCUT][ MADRCUT]| [MADRCUT]|\?\?)\s+\S)/

export type ForceReason = 'unstopped-pty' | 'running-agent-session' | 'submodules' | 'orphan-directory' | 'missing-registration' | 'dirty'

/** Why Force delete would work, or null when it would not (a worktree Git has locked, or any other failure). */
export function forceReason(message: string): ForceReason | null {
  if (message.includes('Worktree is locked by Git.') || message.includes('cannot remove a locked working tree')) return null
  if (message.includes('Failed to physically stop every PTY for worktree:') || message.includes('Timed out waiting for physical PTY teardown:')) return 'unstopped-pty'
  if (message.includes('Refusing to remove worktree with running agent sessions:')) return 'running-agent-session'
  if (message.includes('working trees containing submodules cannot be moved or removed') || message.includes('Worktree has uncommitted or untracked changes, and it contains submodules.')) return 'submodules'
  if (message.includes('Worktree is no longer registered with Git but its directory remains')) return 'orphan-directory'
  if (message.includes('Worktree is no longer registered with Git and its directory is already gone')) return 'missing-registration'
  if (message.includes('Worktree has uncommitted or untracked changes') || message.includes('contains modified or untracked files') || GIT_STATUS_LINE.test(message)) return 'dirty'
  return null
}

export type Changes = { readonly state: 'clean' | 'dirty' | 'unavailable'; readonly count: number }

/** How many entries `git status --porcelain` lists: the uncommitted changes the dialog warns about. */
export function countChanges(porcelain: string): number {
  return porcelain.split('\n').filter((line) => line.trim().length > 0).length
}

// ---------------------------------------------------------------- create

export interface CreateInput {
  /** The project the new worktree belongs to (the parent's). */
  readonly repoId: string
  readonly parent: Pick<Target, 'workspaceId' | 'identityKey'>
  readonly name: string
  /** An agent id from `orca agent installed`; null starts none. */
  readonly agent: string | null
  readonly prompt: string
  readonly environment: string | null
}

/**
 * `orca worktree create` for a child of `parent`. The project is named outright (the CLI would otherwise guess it
 * from the worker's directory), and the parent is looked up on the same server as the new worktree.
 */
export function createArgs(input: CreateInput): string[] {
  const prompt = input.prompt.trim()
  return [
    'worktree',
    'create',
    '--repo',
    `id:${input.repoId}`,
    '--name',
    input.name.trim(),
    '--parent-worktree',
    selectorOf(input.parent),
    ...(input.agent ? ['--agent', input.agent] : []),
    ...(input.agent && prompt ? ['--prompt', prompt] : []),
    ...reach(input.environment)
  ]
}

export type NameProblem = 'empty' | 'unusable'

/**
 * Orca turns a name into a folder and branch name by replacing anything but letters, numbers and `._-` with `-`
 * and trimming dots and dashes from the ends; a name with nothing left, or `.` / `..`, is refused ("Invalid worktree name").
 */
export function nameProblem(name: string): NameProblem | null {
  const trimmed = name.trim()
  if (trimmed === '') return 'empty'
  const cleaned = trimmed
    .replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.-]+|[.-]+$/g, '')
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? 'unusable' : null
}

/** An installed agent, as `orca agent installed` lists it. */
export interface AgentChoice {
  readonly id: string
  readonly name: string
  readonly isDefault: boolean
}

/** The agent the dialog starts with: `claude` when installed (the plugin's default), else the host's default, else the first. */
export function defaultAgent(agents: readonly AgentChoice[]): string | null {
  return agents.find((agent) => agent.id === 'claude')?.id ?? agents.find((agent) => agent.isDefault)?.id ?? agents[0]?.id ?? null
}

// ---------------------------------------------------------------- reading the CLI

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function parseJson(stdout: string): unknown {
  try {
    return JSON.parse(stdout)
  } catch {
    return null
  }
}

/**
 * The CLI's own message for a failed command: `--json` prints `{ok:false, error:{code, message, data}}` on stdout, plain
 * output prints the code then "Next step:" lines on stderr. A message that is only the code gets the first next step.
 */
export function cliFailure(stdout: string, stderr: string): string {
  const answer = parseJson(stdout)
  if (isObject(answer) && isObject(answer.error)) {
    const message = text(answer.error.message) ?? text(answer.error.code) ?? 'failed'
    const steps = isObject(answer.error.data) && Array.isArray(answer.error.data.nextSteps) ? answer.error.data.nextSteps : []
    const first = steps.find((step): step is string => typeof step === 'string')
    return message === text(answer.error.code) && first ? `${message}: ${first}` : message
  }
  return stderr.trim() || stdout.trim() || 'the orca command failed'
}

/** The `result` object of a successful `--json` answer; null when the answer is not one. */
export function cliOutcome(stdout: string): Record<string, unknown> | null {
  const answer = parseJson(stdout)
  return isObject(answer) && answer.ok !== false && isObject(answer.result) ? answer.result : null
}

export interface Created {
  readonly workspaceId: string
  readonly identityKey: string | null
}

/** The answer to a create: the new worktree, or the CLI's own message (a worker error would reach the panel wrapped in the host's). */
export type CreateOutcome = ({ readonly ok: true } & Created) | { readonly ok: false; readonly message: string }

/** The new worktree from `orca worktree create --json`: its id (what opening needs) and identity. */
export function parseCreated(result: Record<string, unknown> | null): Created | null {
  const worktree = result && isObject(result.worktree) ? result.worktree : null
  const workspaceId = text(worktree?.id)
  if (!worktree || !workspaceId) return null
  return { workspaceId, identityKey: isObject(worktree.identity) ? text(worktree.identity.key) : null }
}

/** The agents `orca agent installed --json` lists. */
export function parseAgents(result: Record<string, unknown> | null): AgentChoice[] {
  const list = result?.agents
  if (!Array.isArray(list)) return []
  return list.flatMap((entry): AgentChoice[] => {
    if (!isObject(entry)) return []
    const id = text(entry.id)
    return id ? [{ id, name: text(entry.name) ?? id, isDefault: entry.default === true }] : []
  })
}
