// Reads which agent panes the user has already looked at, from Orca's own profile state. Orca decides that a
// finished agent is Done only until its pane is viewed (the per-pane acknowledgement), but neither its CLI nor the
// plugin API exposes that, so the worker reads `ui.acknowledgedAgentsByPaneKey` from `profile-state.db`, read-only.
// When any step fails the answer is null and the caller falls back to the worktree's unread mark.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, unwatchFile, watchFile, type FileStats } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { parseAcks, type Acks } from './parse'

const DEFAULT_PROFILE = 'local-default'
const PROFILE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const DB_NAME = 'profile-state.db'
const READ_TIMEOUT_MS = 5_000
/** One read serves every status reload that lands within this long; a change in the file drops it at once. */
const CACHE_MS = 1_000
/** How long the file must stay quiet before the watcher reads it: Orca writes in bursts. */
const WATCH_DEBOUNCE_MS = 300
/** How often the database's modification time is looked at. */
const WATCH_POLL_MS = 1_000
const MAC_SQLITE = '/usr/bin/sqlite3'

/** Orca's user-data folders to try, in order: the one it was told to use, then the platform default. */
export function userDataDirs(platform: string, env: Readonly<Record<string, string | undefined>>, home: string): string[] {
  const dirs: string[] = []
  if (env.ORCA_USER_DATA_PATH) dirs.push(env.ORCA_USER_DATA_PATH)
  if (platform === 'darwin') dirs.push(join(home, 'Library', 'Application Support', 'orca'))
  else if (platform === 'win32') dirs.push(join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'orca'))
  else dirs.push(join(env.XDG_CONFIG_HOME || join(home, '.config'), 'orca'))
  return dirs
}

/** The active profile's id from `orca-profile-index.json`; null when the text says none. */
export function activeProfileId(indexText: string): string | null {
  try {
    const index: unknown = JSON.parse(indexText)
    const id = typeof index === 'object' && index !== null ? (index as { activeProfileId?: unknown }).activeProfileId : null
    return typeof id === 'string' && PROFILE_ID.test(id) ? id : null
  } catch {
    return null
  }
}

/** Where Orca keeps the state of the active profile: its index names the profile, else the default one. */
export function findProfileDb(dirs: readonly string[]): string | null {
  for (const dir of dirs) {
    let id: string | null = null
    for (const file of ['orca-profile-index.json', 'orca-profile-index.json.bak']) {
      try {
        const path = join(dir, file)
        if (existsSync(path)) id = activeProfileId(readFileSync(path, 'utf8'))
      } catch {
        // an unreadable index falls through to the next file and then to the default profile
      }
      if (id) break
    }
    for (const profile of id && id !== DEFAULT_PROFILE ? [id, DEFAULT_PROFILE] : [DEFAULT_PROFILE]) {
      const db = join(dir, 'profiles', profile, DB_NAME)
      if (existsSync(db)) return db
    }
  }
  return null
}

function dbPath(): string | null {
  return findProfileDb(userDataDirs(process.platform, process.env, homedir()))
}

// Only the one map comes back (a few KB) instead of the whole `ui` document. `coalesce` makes a missing key an
// empty map (nothing acknowledged yet); a missing `ui` row prints nothing, which is treated as unavailable.
const QUERY = "select coalesce(json_extract(payload,'$.acknowledgedAgentsByPaneKey'),'{}') from profile_state_documents where domain='ui'"

/**
 * Runs Orca's own `sqlite3` (macOS ships it) with `-readonly`, which opens a WAL database without taking a write
 * lock, so Orca's writer is never blocked and the answer includes what is still in the write-ahead log. It is not
 * opened `immutable`: that would skip the log and show a stale map. `node:sqlite` is not used because the worker's
 * Node is Orca's choice and may not have it.
 */
function querySqlite(db: string): Promise<string> {
  const binary = existsSync(MAC_SQLITE) ? MAC_SQLITE : 'sqlite3'
  return new Promise((resolve, reject) => {
    execFile(binary, ['-readonly', '-cmd', '.timeout 1000', db, QUERY], { timeout: READ_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      if (error) reject(error)
      else resolve(stdout)
    })
  })
}

let cached: { readonly at: number; readonly job: Promise<Acks | null> } | null = null
let lastError = ''

/**
 * The acknowledgement map, or null when it cannot be read. A read is shared by every caller within a second;
 * `fresh` skips that. A failure is logged once per distinct message.
 */
export function readAcks(orca: OrcaWorkerApi, fresh = false, now: number = Date.now()): Promise<Acks | null> {
  if (!fresh && cached && now - cached.at < CACHE_MS) return cached.job
  const job = (async (): Promise<Acks | null> => {
    try {
      const db = dbPath()
      if (!db) throw new Error('no Orca profile state found')
      const text = (await querySqlite(db)).trim()
      const acks = text.length > 0 ? parseAcks(text) : null
      if (!acks) throw new Error('profile state has no acknowledgement map')
      lastError = ''
      return acks
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      if (message !== lastError) orca.log(`Orca's acknowledgements unavailable, falling back to unread: ${message}`)
      lastError = message
      return null
    }
  })()
  cached = { at: now, job }
  return job
}

function fingerprint(acks: Acks | null): string {
  return acks === null ? 'null' : JSON.stringify([...acks].sort(([a], [b]) => (a < b ? -1 : 1)))
}

/**
 * Calls `onChange` when the user views an agent pane in Orca. Orca keeps the acknowledgement only in its profile
 * database and fires no event for it, so this polls the modification time of the database and its write-ahead log
 * (a `stat` a second: Orca rewrites the log in place, which `fs.watch` on the folder never reports, and the log can
 * be recreated, which `watchFile` follows). When either moves it waits for the writes to settle, reads the map, and
 * reports only if it differs from the last one. Returns a function that stops watching.
 */
export function watchAcks(orca: OrcaWorkerApi, onChange: () => void): () => void {
  const db = dbPath()
  if (!db) return () => undefined
  const files = [db, `${db}-wal`]
  let timer: ReturnType<typeof setTimeout> | undefined
  let last: string | null = null
  void readAcks(orca, true).then((acks) => {
    last ??= fingerprint(acks)
  })
  const check = async (): Promise<void> => {
    const next = fingerprint(await readAcks(orca, true))
    if (last !== null && next !== last) onChange()
    last = next
  }
  const moved = (current: FileStats, previous: FileStats): void => {
    if (current.mtimeMs === previous.mtimeMs && current.size === previous.size) return
    if (timer !== undefined) return
    timer = setTimeout(() => {
      timer = undefined
      void check()
    }, WATCH_DEBOUNCE_MS)
  }
  for (const file of files) watchFile(file, { interval: WATCH_POLL_MS, persistent: false }, moved)
  return () => {
    if (timer !== undefined) clearTimeout(timer)
    for (const file of files) unwatchFile(file, moved)
  }
}
