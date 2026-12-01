// The few Node APIs the worker uses, so `tsc` checks it without installing @types/node.

declare module 'node:child_process' {
  export function execFile(
    file: string,
    args: readonly string[],
    options: { timeout?: number; maxBuffer?: number; env?: Record<string, string | undefined> },
    callback: (error: Error | null, stdout: string, stderr: string) => void
  ): unknown
}

declare module 'node:fs' {
  export function existsSync(path: string): boolean
  export function readFileSync(path: string, encoding: 'utf8'): string
  export interface FileStats {
    readonly mtimeMs: number
    readonly size: number
  }
  export function watchFile(
    path: string,
    options: { interval?: number; persistent?: boolean },
    listener: (current: FileStats, previous: FileStats) => void
  ): unknown
  export function unwatchFile(path: string, listener?: (current: FileStats, previous: FileStats) => void): void
}

declare module 'node:os' {
  export function homedir(): string
}

declare module 'node:path' {
  export function join(...segments: string[]): string
}

declare const process: { readonly execPath: string; readonly platform: string; readonly env: Record<string, string | undefined> }
