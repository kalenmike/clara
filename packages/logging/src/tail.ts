import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs'

const MAX_LOG_BYTES = 256 * 1024

/**
 * Read the last lines of a log without loading more than a bounded window. A
 * missing file reads as `exists: false`.
 */
export function readLogTail(
  path: string,
  lines: number
): { exists: boolean; lines: string[]; truncated: boolean } {
  if (!existsSync(path)) return { exists: false, lines: [], truncated: false }
  let size: number
  try {
    size = statSync(path).size
  } catch {
    return { exists: false, lines: [], truncated: false }
  }
  const start = Math.max(0, size - MAX_LOG_BYTES)
  const length = size - start
  const buffer = Buffer.alloc(length)
  if (length > 0) {
    const fd = openSync(path, 'r')
    try {
      readSync(fd, buffer, 0, length, start)
    } finally {
      closeSync(fd)
    }
  }
  const parts = buffer.toString('utf8').split(/\r?\n/)
  if (parts.at(-1) === '') parts.pop()
  if (start > 0) parts.shift()
  const result = parts.slice(-lines)
  return {
    exists: true,
    lines: result,
    truncated: start > 0 || parts.length > lines,
  }
}
