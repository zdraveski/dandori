// The agent-report inbox on disk (see reports.ts). The safe read follows csavur/simple-todo (MIT),
// src/worker/files.ts (inboxFileAt): move the inbox aside, read that, and read a leftover first next time.
import { lstat, open, rename, rm, type FileHandle } from 'node:fs/promises'
import { decodeText } from './reports'

/** The most of an inbox read at once: past it, only the whole lines before it are read, and the rest goes with the file. */
export const INBOX_READ_MAX = 256 * 1024

/** The first `max` bytes of a regular file at `path` and whether it holds more; null when missing, throws on symlink or non-regular (e.g. directory/FIFO). */
async function readHead(path: string, max: number): Promise<{ bytes: Uint8Array; more: boolean } | null> {
  try {
    const ls = await lstat(path)
    if (!ls.isFile()) throw new Error('inbox is not a regular file')
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === 'ENOENT') return null
    throw error
  }
  let file: FileHandle
  try {
    file = await open(path, 'r')
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === 'ENOENT') return null
    throw error
  }
  try {
    const buffer = new Uint8Array(max + 1)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, length)
      if (bytesRead === 0) break
      length += bytesRead
    }
    return { bytes: buffer.subarray(0, Math.min(length, max)), more: length > max }
  } finally {
    await file.close()
  }
}

/** The file calls readInbox makes; tests swap one for a failing one. */
export const inboxFiles = { read: readHead, rename, rm }

/**
 * Hands the inbox's text to `apply`: first a `.taken` copy a stopped run left, then the inbox itself, moved
 * aside to `.taken` before it is read, so a line an agent appends meanwhile starts a new inbox. Each `.taken`
 * is removed only after `apply` returned, so a failed apply leaves its lines for the next read. A `.taken` that
 * is there but cannot be read is an error, and the inbox is not moved over it. `apply` is told whether its text is
 * such a leftover (lines a stopped run may have applied already). The texts read, and whether one
 * was cut at INBOX_READ_MAX.
 */
export async function readInbox(path: string, apply: (text: string, leftover: boolean) => Promise<void>): Promise<{ texts: string[]; cut: boolean }> {
  const taken = `${path}.taken`
  const texts: string[] = []
  let cut = false
  const drain = async (leftover: boolean): Promise<void> => {
    const head = await inboxFiles.read(taken, INBOX_READ_MAX)
    if (head === null) return
    let text = decodeText(head.bytes)
    if (head.more) {
      cut = true
      text = text.slice(0, text.lastIndexOf('\n') + 1)
    }
    if (text.trim()) {
      texts.push(text)
      await apply(text, leftover)
    }
    await inboxFiles.rm(taken, { force: true })
  }
  await drain(true)
  try {
    await inboxFiles.rename(path, taken)
  } catch {
    // No inbox (nothing appended since the last read), or a shell has it open: tried again next time.
    return { texts, cut }
  }
  await drain(false)
  return { texts, cut }
}
