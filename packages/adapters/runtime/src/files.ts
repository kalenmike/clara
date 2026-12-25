import {
  closeSync,
  existsSync,
  openSync,
  readSync,
  readdirSync,
  realpathSync,
  statSync,
} from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { ClaraFileContent, ClaraFileEntry, ClaraFileSystemEntry } from '@clara/api-contract'
import { AdapterError } from './errors.ts'

const SKIPPED = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.turbo',
  '.cache',
  '.venv',
  'venv',
  '__pycache__',
  'target',
  'vendor',
  '.gradle',
  '.idea',
])

const MAX_SCAN = 20_000
const MAX_RESULTS = 200
const MAX_WALK_MS = 1_500
/** One directory listing is a page in the tree, not a workspace export. */
const MAX_LIST_ENTRIES = 500
/** A browsable file is rendered in the client, so keep one read small. */
export const MAX_READ_BYTES = 512 * 1024
const BINARY_SNIFF_BYTES = 8 * 1024

/** Find files and directories for composer mentions. Read-only and bounded. */
export function findFiles(input: {
  directory: string
  query?: string
  type?: 'file' | 'directory'
  limit?: number
}): ClaraFileSystemEntry[] {
  if (!existsSync(input.directory)) return []
  const query = (input.query ?? '').trim().toLowerCase()
  const limit = Math.min(Math.max(input.limit ?? 50, 1), MAX_RESULTS)
  const started = Date.now()
  const results: ClaraFileSystemEntry[] = []
  let scanned = 0

  const walk = (directory: string) => {
    if (results.length >= limit || scanned >= MAX_SCAN || Date.now() - started > MAX_WALK_MS) {
      return
    }
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (results.length >= limit || scanned >= MAX_SCAN || Date.now() - started > MAX_WALK_MS) {
        return
      }
      if (entry.name.startsWith('.') && entry.name !== '.claude') continue
      const path = join(directory, entry.name)
      const type = entry.isDirectory() ? 'directory' : 'file'
      if (entry.isDirectory() && SKIPPED.has(entry.name)) continue
      scanned += 1
      const relativePath = relative(input.directory, path)
      const matches = query.length === 0 || relativePath.toLowerCase().includes(query)
      if (matches && (!input.type || input.type === type)) {
        results.push({ path, type })
      }
      if (entry.isDirectory()) walk(path)
    }
  }

  walk(input.directory)
  return results
}

/**
 * List one directory under a workspace root. Paths are relative to the root so
 * the harness host layout never reaches the client. Hidden files are included
 * because a file browser needs them; heavy build and cache directories are not.
 */
export function listDirectory(input: { directory: string; path?: string }): {
  entries: ClaraFileEntry[]
  truncated: boolean
} {
  const { root, target } = resolveInside(input.directory, input.path)
  let stat
  try {
    stat = statSync(target)
  } catch {
    throw new AdapterError(404, 'not_found', 'That directory does not exist')
  }
  if (!stat.isDirectory()) {
    throw new AdapterError(400, 'not_a_directory', 'That path is not a directory')
  }

  let dirents
  try {
    dirents = readdirSync(target, { withFileTypes: true })
  } catch {
    throw new AdapterError(403, 'unreadable', 'That directory could not be read')
  }

  const entries: ClaraFileEntry[] = []
  let truncated = false

  for (const dirent of dirents) {
    if (entries.length >= MAX_LIST_ENTRIES) {
      truncated = true
      break
    }

    const path = join(target, dirent.name)
    let info
    try {
      info = statSync(path)
    } catch {
      continue
    }
    if (info.isDirectory() && SKIPPED.has(dirent.name)) continue
    // Follow symlinks only when the target stays in the workspace.
    if (dirent.isSymbolicLink() && !within(root, realpathSync(path))) continue
    if (!info.isFile() && !info.isDirectory()) continue

    entries.push({
      name: dirent.name,
      path: toPosix(relative(root, path)),
      type: info.isDirectory() ? 'directory' : 'file',
      ...(info.isFile() ? { size: info.size } : {}),
    })
  }

  entries.sort((left, right) => {
    if (left.type !== right.type) return left.type === 'directory' ? -1 : 1
    return left.name.localeCompare(right.name, undefined, { sensitivity: 'base' })
  })
  return { entries, truncated }
}

/**
 * Read a UTF-8 text file under a workspace root. The body is capped so one
 * request cannot pull a large file through the sealed adapter stream; a larger
 * file returns the prefix with `truncated` set. Binary files return no content.
 */
export function readTextFile(input: {
  directory: string
  path: string
  maxBytes?: number
}): ClaraFileContent {
  if (!input.path) {
    throw new AdapterError(400, 'invalid_path', 'A file path is required')
  }
  const { root, target } = resolveInside(input.directory, input.path)
  let info
  try {
    info = statSync(target)
  } catch {
    throw new AdapterError(404, 'not_found', 'That file does not exist')
  }
  if (info.isDirectory()) {
    throw new AdapterError(400, 'not_a_file', 'That path is a directory')
  }
  if (!info.isFile()) {
    throw new AdapterError(400, 'not_a_file', 'That path is not a regular file')
  }

  const limit = Math.min(Math.max(input.maxBytes ?? MAX_READ_BYTES, 1), MAX_READ_BYTES)
  const length = Math.min(info.size, limit)
  const truncated = info.size > limit
  const buffer = Buffer.alloc(length)
  if (length > 0) {
    const descriptor = openSync(target, 'r')
    try {
      readSync(descriptor, buffer, 0, length, 0)
    } finally {
      closeSync(descriptor)
    }
  }

  const binary = !isTextBuffer(buffer, truncated)

  return {
    path: toPosix(relative(root, target)),
    content: binary ? '' : buffer.toString('utf8'),
    size: info.size,
    truncated,
    binary,
  }
}

/** Resolve a workspace-relative path and reject anything that escapes it. */
function resolveInside(
  directory: string,
  path: string | undefined
): { root: string; target: string } {
  if (!directory || !isAbsolute(directory)) {
    throw new AdapterError(400, 'invalid_path', 'A workspace directory is required')
  }
  if (path && (isAbsolute(path) || path.includes('\0'))) {
    throw new AdapterError(400, 'invalid_path', 'That path is not relative to the workspace')
  }

  let root
  try {
    root = realpathSync(directory)
  } catch {
    throw new AdapterError(404, 'not_found', 'That workspace directory does not exist')
  }
  const candidate = path ? resolve(root, path) : root
  if (!within(root, candidate)) {
    throw new AdapterError(403, 'outside_workspace', 'That path is outside the workspace')
  }

  let target
  try {
    target = realpathSync(candidate)
  } catch {
    throw new AdapterError(404, 'not_found', 'That path does not exist')
  }
  if (!within(root, target)) {
    throw new AdapterError(403, 'outside_workspace', 'That path is outside the workspace')
  }
  return { root, target }
}

/** Whether the start of a file reads as UTF-8 text. A cut prefix can end mid-character. */
export function isTextBuffer(buffer: Buffer, truncated: boolean): boolean {
  return !buffer.subarray(0, BINARY_SNIFF_BYTES).includes(0) && (truncated || isUtf8(buffer))
}

export function within(root: string, candidate: string): boolean {
  const path = relative(root, candidate)
  return path === '' || (!path.startsWith('..') && !isAbsolute(path))
}

function toPosix(path: string): string {
  return sep === '/' ? path : path.split(sep).join('/')
}

function isUtf8(buffer: Buffer): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer)
    return true
  } catch {
    return false
  }
}
