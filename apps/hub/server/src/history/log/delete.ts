import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { acquireFileLock, ensureDirectory, fsyncDirectory, type FileLock } from './io.ts'
import { assertThreadID, threadDirectory, threadLockPath, threadsDirectory } from './manifest.ts'

const DELETING_PREFIX = '.deleting-'
const THREAD_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** Every live transcript directory, including logs with a corrupt manifest. */
export function listTranscriptThreadIDs(rootDir: string): string[] {
  const directory = threadsDirectory(rootDir)
  let entries: string[]
  try {
    entries = readdirSync(directory)
  } catch {
    return []
  }
  return entries
    .filter(
      (entry) =>
        entry.length <= 200 &&
        !entry.startsWith(DELETING_PREFIX) &&
        entry !== '.' &&
        entry !== '..' &&
        THREAD_ID_PATTERN.test(entry)
    )
    .sort()
}

export function hasTranscriptLog(rootDir: string, threadID: string): boolean {
  try {
    return existsSync(threadDirectory(rootDir, assertThreadID(threadID)))
  } catch {
    return false
  }
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOENT'
  )
}

/**
 * Remove one thread's log atomically enough to recover from a crash: the live
 * directory is renamed to a hidden trash name first, so readers and writers
 * never see a half-deleted log. Repeated calls are no-ops once the directory is
 * gone. The writer lock prevents racing a live append.
 */
export function deleteTranscriptLog(rootDir: string, threadID: string): boolean {
  const id = assertThreadID(threadID)
  const directory = threadDirectory(rootDir, id)
  if (!existsSync(directory)) return false

  let lock: FileLock | undefined
  try {
    lock = acquireFileLock(threadLockPath(rootDir, id), id)
    if (!existsSync(directory)) return false
    ensureDirectory(threadsDirectory(rootDir))
    const trash = join(
      threadsDirectory(rootDir),
      `${DELETING_PREFIX}${id}-${process.pid}-${randomBytes(6).toString('hex')}`
    )
    try {
      renameSync(directory, trash)
    } catch (error) {
      if (isEnoent(error)) return false
      throw error
    }
    fsyncDirectory(threadsDirectory(rootDir))
    rmSync(trash, { recursive: true, force: true })
    fsyncDirectory(threadsDirectory(rootDir))
    return true
  } finally {
    lock?.release()
  }
}

/** Finish any thread directories a crashed delete left in the hidden trash. */
export function cleanupDeletedTranscriptLogs(rootDir: string): void {
  const directory = threadsDirectory(rootDir)
  let entries: string[]
  try {
    entries = readdirSync(directory)
  } catch {
    return
  }
  let removed = false
  for (const entry of entries) {
    if (!entry.startsWith(DELETING_PREFIX)) continue
    rmSync(join(directory, entry), { recursive: true, force: true })
    removed = true
  }
  if (removed) {
    try {
      fsyncDirectory(directory)
    } catch {
      // The next startup can finish cleanup if the directory disappears.
    }
  }
}
