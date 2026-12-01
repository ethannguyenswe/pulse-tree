// Runs the real panel (src/panel/main.ts) in a plain browser page against the sample data in fixture.ts.
// Dev only: the plugin never loads this file. The page's URL hash picks what to show:
//   collapsed=<key>,<key>   stored collapse keys (the hosts to show closed)
//   lang=zh                 the Chinese strings
//   act=<step>;<step>       what to do after the first draw, one step every 700 ms:
//                             chip=<hostId>:<status>[:alt]   press a status chip on a host row
//                             key=<key>                      press a key (Escape, n, p)
//                             seen=1                         a status changes under an open scope (as after Mark all seen)
import type { WorktreeStatus } from '../../../src/types'
import { sampleTree } from './fixture'

interface Hook {
  orca: unknown
  emit: (name: string) => void
}
const page = window as unknown as Hook

const params = new URLSearchParams(location.hash.slice(1))
const now = Date.now()
const handlers = new Map<string, Array<(payload: unknown) => void>>()
const store = new Map<string, unknown>([['collapsed', (params.get('collapsed') ?? '').split(',').filter(Boolean)]])

// `seen=1`: one done worktree on build-01 has been viewed, so it is idle now.
let seen = false
const change = (host: string, name: string): WorktreeStatus | null => (seen && host === 'env-build-01' && name === 'bump-deps' ? 'idle' : null)

page.orca = {
  locale: params.get('lang') ?? 'en',
  storage: {
    get: async (key: string) => store.get(key) ?? null,
    set: async (key: string, value: unknown) => void store.set(key, value),
    delete: async (key: string) => void store.delete(key)
  },
  on: (event: string, handler: (payload: unknown) => void) => void handlers.set(event, [...(handlers.get(event) ?? []), handler]),
  host: { call: async () => ({}) },
  plugin: {
    on: () => undefined,
    request: async (name: string, input?: { hostId?: string }) => {
      if (name === 'tree.load') return sampleTree(now, change)
      if (name === 'tree.remote') return { node: sampleTree(now, change).nodes.find((node) => node.hostId === input?.hostId) }
      if (name === 'worktree.markRead') return { total: 0, failed: [] }
      return {}
    }
  }
}
page.emit = (name) => handlers.get(name)?.forEach((handler) => handler({}))

await import('../../../src/panel/main')

function step(text: string): void {
  const [kind, argument = ''] = text.split('=')
  if (kind === 'chip') {
    const [host, status, alt] = argument.split(':')
    const chip = document.querySelector<HTMLElement>(`.host-chip[data-host="${host}"][data-status="${status}"]`)
    chip?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, altKey: alt === 'alt' }))
  } else if (kind === 'key') {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: argument, bubbles: true }))
  } else if (kind === 'seen') {
    seen = true
    page.emit('agent.status.changed')
  }
}

const steps = (params.get('act') ?? '').split(';').filter(Boolean)
steps.forEach((text, index) => setTimeout(() => step(text), 300 + index * 700))
