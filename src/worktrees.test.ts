import { assert, test } from 'orca/testing'
import type { TreeNode } from './types'
import {
  childTargets,
  cliFailure,
  cliOutcome,
  countChanges,
  createArgs,
  defaultAgent,
  deleteMode,
  deleteSteps,
  descendantTargets,
  detachArgs,
  forceReason,
  mapLimit,
  markReadArgs,
  menuItems,
  nameProblem,
  parseAgents,
  parseCreated,
  removeArgs,
  selectorOf,
  targetOf,
  type Target
} from './worktrees'

function node(key: string, children: TreeNode[] = [], fields: Partial<TreeNode> = {}): TreeNode {
  return {
    key,
    kind: 'worktree',
    label: key,
    detail: null,
    path: `/r/${key}`,
    workspaceId: `r::/r/${key}`,
    workspaceName: key,
    branch: null,
    unread: false,
    hostId: 'local',
    hostKind: null,
    online: null,
    lastSeenAt: null,
    identityKey: `wt2:local:${key}`,
    status: null,
    statusSince: null,
    repoId: 'r',
    primary: false,
    folder: false,
    children,
    ...fields
  }
}

const idle = { descendants: 0, pending: false }

// ---------------------------------------------------------------- menu rules

test('a worktree row has New Child Worktree and Delete; hosts, folders and empty rows have no menu', () => {
  const items = menuItems(node('feat'), idle)
  assert.equal(items?.newChild, true)
  assert.deepEqual(items?.delete, { label: 'delete', disabled: false, primary: false })
  assert.equal(menuItems(node('h', [], { kind: 'host', workspaceId: null }), idle), null)
  assert.equal(menuItems(node('d', [], { kind: 'folder', workspaceId: null }), idle), null)
  assert.equal(menuItems(node('p', [], { kind: 'repo', workspaceId: null }), idle), null)
  assert.equal(menuItems(node('e', [], { kind: 'empty', workspaceId: null }), idle), null)
})

test('a single-worktree project row has the menu too: it opens a worktree', () => {
  assert.notEqual(menuItems(node('p', [], { kind: 'repo', primary: true }), idle), null)
})

test('Delete says "with Descendants" when the worktree has children, at any depth', () => {
  assert.equal(menuItems(node('feat'), { descendants: 1, pending: false })?.delete.label, 'deleteWithDescendants')
  assert.equal(menuItems(node('feat'), { descendants: 4, pending: false })?.delete.label, 'deleteWithDescendants')
})

test('the primary worktree cannot be deleted, and says why', () => {
  const items = menuItems(node('main', [], { primary: true }), idle)
  assert.deepEqual(items?.delete, { label: 'delete', disabled: true, primary: true })
  assert.equal(items?.newChild, true)
})

test('while a delete is pending the item reads Deleting… and is disabled, whatever else holds', () => {
  const pending = menuItems(node('feat'), { descendants: 2, pending: true })
  assert.deepEqual(pending?.delete, { label: 'deleting', disabled: true, primary: false })
})

test('a folder workspace has no New Child Worktree; Delete stays', () => {
  const items = menuItems(node('f', [], { folder: true }), idle)
  assert.equal(items?.newChild, false)
  assert.equal(items?.delete.disabled, false)
})

test('an archived worktree has no New Child Worktree; a worktree with no project cannot create one', () => {
  assert.equal(menuItems(node('old'), { ...idle, archived: true })?.newChild, false)
  assert.equal(menuItems(node('x', [], { repoId: null }), idle)?.newChild, false)
})

test('descendants come deepest first; children are the direct ones only', () => {
  const tree = node('a', [node('b', [node('c'), node('d', [node('e')])]), node('f')])
  assert.deepEqual(descendantTargets(tree).map((target) => target.name), ['c', 'e', 'd', 'b', 'f'])
  assert.deepEqual(childTargets(tree).map((target) => target.name), ['b', 'f'])
  assert.deepEqual(descendantTargets(node('leaf')), [])
})

test('a target is named by its identity when it has one, else by its id', () => {
  const target = targetOf(node('feat'))
  assert.equal(target && selectorOf(target), 'identity:wt2:local:feat')
  const bare = targetOf(node('feat', [], { identityKey: null }))
  assert.equal(bare && selectorOf(bare), 'id:r::/r/feat')
  assert.equal(targetOf(node('h', [], { workspaceId: null })), null)
})

// ---------------------------------------------------------------- delete arguments

const parent: Target = { workspaceId: 'r::/r/parent', identityKey: 'wt2:local:parent', name: 'parent', path: '/r/parent' }
const kid: Target = { workspaceId: 'r::/r/kid', identityKey: null, name: 'kid', path: '/r/kid' }
const grandkid: Target = { workspaceId: 'r::/r/grandkid', identityKey: 'wt2:local:grandkid', name: 'grandkid', path: '/r/grandkid' }
const below = { children: [kid], descendants: [grandkid, kid] }

test('a plain delete is one rm that keeps an unmerged branch, forced only after Git refused', () => {
  assert.deepEqual(removeArgs(parent, { force: false, environment: null }), ['worktree', 'rm', '--worktree', 'identity:wt2:local:parent', '--delete-branch'])
  assert.deepEqual(removeArgs(parent, { force: true, environment: null }), ['worktree', 'rm', '--worktree', 'identity:wt2:local:parent', '--force', '--delete-branch'])
})

test('on a paired server every command gets --environment', () => {
  assert.deepEqual(removeArgs(kid, { force: false, environment: 'srv' }), ['worktree', 'rm', '--worktree', 'id:r::/r/kid', '--delete-branch', '--environment', 'srv'])
  assert.deepEqual(detachArgs(kid, 'srv'), ['worktree', 'set', '--worktree', 'id:r::/r/kid', '--no-parent', '--environment', 'srv'])
})

test('with no children the mode is a plain delete whatever the checkbox says', () => {
  assert.equal(deleteMode(0, false), 'only')
  assert.equal(deleteMode(0, true), 'only')
  assert.equal(deleteMode(2, false), 'all')
  assert.equal(deleteMode(2, true), 'detach')
})

test('Delete all removes the descendants deepest first, then the worktree, every one forced', () => {
  const steps = deleteSteps(parent, { mode: 'all', force: false }, below, null)
  assert.deepEqual(steps.map((args) => args[3]), ['identity:wt2:local:grandkid', 'id:r::/r/kid', 'identity:wt2:local:parent'])
  assert.ok(steps.every((args) => args[1] === 'rm' && args.includes('--force') && args.includes('--delete-branch')))
})

test('Detach and keep makes each direct child top-level, then deletes only the parent', () => {
  const steps = deleteSteps(parent, { mode: 'detach', force: false }, below, 'srv')
  assert.deepEqual(steps, [
    ['worktree', 'set', '--worktree', 'id:r::/r/kid', '--no-parent', '--environment', 'srv'],
    ['worktree', 'rm', '--worktree', 'identity:wt2:local:parent', '--delete-branch', '--environment', 'srv']
  ])
})

test('Force delete after a refusal is the same rm with --force', () => {
  assert.deepEqual(deleteSteps(parent, { mode: 'only', force: true }, { children: [], descendants: [] }, null), [
    ['worktree', 'rm', '--worktree', 'identity:wt2:local:parent', '--force', '--delete-branch']
  ])
})

// ---------------------------------------------------------------- Orca's reading of a refusal

test('Git refusals that Force delete can overrule are recognised as Orca does', () => {
  assert.equal(forceReason('Worktree has uncommitted or untracked changes'), 'dirty')
  assert.equal(forceReason('fatal: x contains modified or untracked files, use --force to delete it'), 'dirty')
  assert.equal(forceReason('Failed to delete worktree at /r/x. M file.ts'), 'dirty')
  assert.equal(forceReason('Refusing to remove worktree with running agent sessions: abc'), 'running-agent-session')
  assert.equal(forceReason('Failed to physically stop every PTY for worktree: x'), 'unstopped-pty')
  assert.equal(forceReason('Worktree is no longer registered with Git but its directory remains'), 'orphan-directory')
  assert.equal(forceReason('Worktree has uncommitted or untracked changes, and it contains submodules.'), 'submodules')
})

test('a locked worktree and any other failure cannot be forced', () => {
  assert.equal(forceReason('Worktree is locked by Git. Lock reason: x'), null)
  assert.equal(forceReason('cannot remove a locked working tree'), null)
  assert.equal(forceReason('selector_not_found'), null)
})

test('uncommitted changes are the lines git status lists', () => {
  assert.equal(countChanges(''), 0)
  assert.equal(countChanges(' M a.ts\n?? b.ts\n'), 2)
})

// ---------------------------------------------------------------- create arguments

test('a child worktree is created under its parent, in its project, with the agent and prompt', () => {
  assert.deepEqual(createArgs({ repoId: 'r', parent: parent, name: ' fix-it ', agent: 'claude', prompt: ' do it ', environment: null }), [
    'worktree', 'create', '--repo', 'id:r', '--name', 'fix-it', '--parent-worktree', 'identity:wt2:local:parent', '--agent', 'claude', '--prompt', 'do it'
  ])
})

test('no agent means no agent flag, and a prompt without an agent is dropped', () => {
  const args = createArgs({ repoId: 'r', parent, name: 'x', agent: null, prompt: 'ignored', environment: null })
  assert.equal(args.includes('--agent'), false)
  assert.equal(args.includes('--prompt'), false)
})

test('an empty prompt is not sent', () => {
  assert.equal(createArgs({ repoId: 'r', parent, name: 'x', agent: 'claude', prompt: '  ', environment: null }).includes('--prompt'), false)
})

test('on a paired server the child is created there, with the parent looked up on the same server', () => {
  const args = createArgs({ repoId: 'srv-repo', parent: kid, name: 'x', agent: null, prompt: '', environment: 'srv' })
  assert.deepEqual(args.slice(-2), ['--environment', 'srv'])
  assert.deepEqual(args.slice(2, 4), ['--repo', 'id:srv-repo'])
  assert.equal(args.includes('--parent-environment'), false)
})

test('names: empty is refused, so is one with nothing left once Orca cleans it; spaces and punctuation are fine', () => {
  assert.equal(nameProblem(''), 'empty')
  assert.equal(nameProblem('   '), 'empty')
  assert.equal(nameProblem('...'), 'unusable')
  assert.equal(nameProblem('---'), 'unusable')
  assert.equal(nameProblem('!!!'), 'unusable')
  assert.equal(nameProblem('..'), 'unusable')
  assert.equal(nameProblem('fix login bug'), null)
  assert.equal(nameProblem('feature/x'), null)
  assert.equal(nameProblem('修复登录'), null)
})

test('the dialog starts on claude when it is installed, else the host’s default, else the first', () => {
  const agents = [
    { id: 'cursor', name: 'Cursor', isDefault: true },
    { id: 'claude', name: 'Claude', isDefault: false }
  ]
  assert.equal(defaultAgent(agents), 'claude')
  assert.equal(defaultAgent([agents[0], { id: 'hermes', name: 'Hermes', isDefault: false }]), 'cursor')
  assert.equal(defaultAgent([{ id: 'hermes', name: 'Hermes', isDefault: false }]), 'hermes')
  assert.equal(defaultAgent([]), null)
})

// ---------------------------------------------------------------- reading the CLI

test('a failed --json answer gives the CLI’s message; a bare code gets its first next step', () => {
  const full = JSON.stringify({ ok: false, error: { code: 'x', message: 'Worktree is locked by Git.' } })
  assert.equal(cliFailure(full, ''), 'Worktree is locked by Git.')
  const bare = JSON.stringify({ ok: false, error: { code: 'selector_not_found', message: 'selector_not_found', data: { nextSteps: ['No workspace matched.'] } } })
  assert.equal(cliFailure(bare, ''), 'selector_not_found: No workspace matched.')
  assert.equal(cliFailure('', ' boom \n'), 'boom')
  assert.equal(cliFailure('not json', ''), 'not json')
})

test('a successful answer is its result; a failed one is not', () => {
  assert.deepEqual(cliOutcome(JSON.stringify({ ok: true, result: { a: 1 } })), { a: 1 })
  assert.equal(cliOutcome(JSON.stringify({ ok: false, error: {} })), null)
  assert.equal(cliOutcome('nope'), null)
})

test('the new worktree is read from the create answer: its id and identity', () => {
  assert.deepEqual(parseCreated({ worktree: { id: 'r::/r/new', identity: { key: 'wt2:local:new' } } }), { workspaceId: 'r::/r/new', identityKey: 'wt2:local:new' })
  assert.deepEqual(parseCreated({ worktree: { id: 'r::/r/new' } }), { workspaceId: 'r::/r/new', identityKey: null })
  assert.equal(parseCreated({ worktree: {} }), null)
  assert.equal(parseCreated(null), null)
})

test('the agents Orca offers, with its default marked', () => {
  assert.deepEqual(parseAgents({ agents: [{ id: 'claude', name: 'Claude', default: false }, { id: 'cursor', name: 'Cursor', default: true }, { nope: 1 }] }), [
    { id: 'claude', name: 'Claude', isDefault: false },
    { id: 'cursor', name: 'Cursor', isDefault: true }
  ])
  assert.deepEqual(parseAgents(null), [])
})

test('mark read is `worktree set --read` on the worktree’s selector, with the server for a paired one', () => {
  const target = { workspaceId: 'repo::/p', identityKey: 'wt2:abc', name: 'p', path: '/p' }
  assert.deepEqual(markReadArgs(target, null), ['worktree', 'set', '--worktree', 'identity:wt2:abc', '--read'])
  assert.deepEqual(markReadArgs({ ...target, identityKey: null }, 'env-1'), ['worktree', 'set', '--worktree', 'id:repo::/p', '--read', '--environment', 'env-1'])
})

test('mapLimit never runs more than the limit at once, and keeps the order of its items', async () => {
  let running = 0
  let peak = 0
  const items = Array.from({ length: 10 }, (_, index) => index)
  const results = await mapLimit(items, 3, async (item) => {
    running += 1
    peak = Math.max(peak, running)
    await new Promise((resolve) => setTimeout(resolve, 5 - (item % 3)))
    running -= 1
    return item * 2
  })
  assert.deepEqual(results, items.map((item) => item * 2))
  assert.equal(peak, 3)
  assert.deepEqual(await mapLimit([], 4, async (item: number) => item), [])
})
