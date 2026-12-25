// The few Node built-ins the worker uses; it runs in Node, but the plugin has no @types/node.
declare module 'node:fs/promises' {
  export function readFile(path: string, encoding: 'utf8' | 'base64'): Promise<string>
  export function readFile(path: string): Promise<Uint8Array>
  export function writeFile(path: string, data: string | Uint8Array, options?: { flag?: 'w' | 'wx'; mode?: number; encoding?: 'base64' }): Promise<void>
  export function lstat(path: string): Promise<{ isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean; size: number; mtimeMs: number }>
  export function realpath(path: string): Promise<string>
  export function chmod(path: string, mode: number): Promise<void>
  export function utimes(path: string, atime: Date, mtime: Date): Promise<void>
  export function mkdir(path: string, options: { recursive: true; mode?: number }): Promise<string | undefined>
  export function mkdtemp(prefix: string): Promise<string>
  export function readdir(path: string): Promise<string[]>
  export type Dirent = { name: string; isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean }
  export function readdir(path: string, options: { withFileTypes: true }): Promise<Dirent[]>
  export function symlink(target: string, path: string, type?: 'dir' | 'file' | 'junction'): Promise<void>
  export function rename(from: string, to: string): Promise<void>
  export function rm(path: string, options?: { force?: boolean; recursive?: boolean; maxRetries?: number; retryDelay?: number }): Promise<void>
  export function stat(path: string): Promise<{ isDirectory(): boolean; isFile(): boolean; size: number; mtimeMs: number; mode: number }>
  export type FileHandle = {
    read(buffer: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesRead: number }>
    close(): Promise<void>
  }
  export function open(path: string, flags: 'r'): Promise<FileHandle>
}

declare module 'node:child_process' {
  export type ChildProcess = {
    pid?: number
    stdout: { setEncoding(encoding: 'utf8'): void; on(event: 'data', listener: (chunk: unknown) => void): void; destroy(): void } | null
    stderr: { setEncoding(encoding: 'utf8'): void; on(event: 'data', listener: (chunk: unknown) => void): void; destroy(): void } | null
    on(event: 'error', listener: (error: Error) => void): ChildProcess
    on(event: 'close' | 'exit', listener: (code: number | null) => void): ChildProcess
  }
  export function spawn(command: string, args: readonly string[], options: { cwd?: string; shell?: boolean; windowsHide?: boolean; detached?: boolean; stdio?: 'ignore' | readonly ('ignore' | 'pipe')[]; env?: Record<string, string | undefined> }): ChildProcess
}
declare const process: { kill(pid: number, signal: string): boolean; env: Record<string, string | undefined> }

declare module 'node:fs' {
  export function existsSync(path: string): boolean
}

declare module 'node:url' {
  export function fileURLToPath(url: URL | string): string
}

declare module 'node:os' {
  export function platform(): string
  export function tmpdir(): string
  export function homedir(): string
}
