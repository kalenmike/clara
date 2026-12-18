import { randomBytes } from 'node:crypto'
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  ftruncateSync,
  writeSync,
} from 'node:fs'
import { dirname } from 'node:path'
import { TranscriptLockedError } from './errors.ts'

const DIRECTORY_MODE = 0o700
const FILE_MODE = 0o600

function isErrno(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  )
}

export function ensureDirectory(path: string): void {
  mkdirSync(path, { recursive: true, mode: DIRECTORY_MODE })
  chmodSync(path, DIRECTORY_MODE)
}

export function fsyncDirectory(path: string): void {
  let fd: number | undefined
  try {
    fd = openSync(path, 'r')
    fsyncSync(fd)
  } catch (error) {
    if (isErrno(error, 'EINVAL') || isErrno(error, 'ENOTSUP')) return
    throw error
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

export function writeFileDurableAtomic(path: string, data: string | Uint8Array): void {
  const directory = dirname(path)
  ensureDirectory(directory)
  const temp = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  const fd = openSync(temp, 'wx', FILE_MODE)
  try {
    writeSync(fd, typeof data === 'string' ? Buffer.from(data, 'utf8') : data)
    fsyncSync(fd)
  } catch (error) {
    closeSync(fd)
    rmSync(temp, { force: true })
    throw error
  }
  closeSync(fd)
  try {
    renameSync(temp, path)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
  fsyncDirectory(directory)
}

export function appendLineDurable(path: string, line: string): number {
  const buffer = Buffer.from(`${line}\n`, 'utf8')
  const fd = openSync(path, 'a', FILE_MODE)
  try {
    writeSync(fd, buffer)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  return buffer.length
}

export function createLineFileDurable(path: string, line: string): number {
  const buffer = Buffer.from(`${line}\n`, 'utf8')
  const fd = openSync(path, 'wx', FILE_MODE)
  let open = true
  try {
    writeSync(fd, buffer)
    fsyncSync(fd)
    closeSync(fd)
    open = false
  } catch (error) {
    if (open) closeSync(fd)
    rmSync(path, { force: true })
    throw error
  }
  fsyncDirectory(dirname(path))
  return buffer.length
}

export function fileExists(path: string): boolean {
  return existsSync(path)
}

export function removeFile(path: string): void {
  rmSync(path, { force: true })
}

export type FileLock = {
  path: string
  token: string
  release: () => void
}

type LockPayload = {
  pid: number
  token: string
  createdAt: number
}

function processIsAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return isErrno(error, 'EPERM')
  }
}

function readLockPayload(path: string): LockPayload | undefined {
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
    const payload = raw as Record<string, unknown>
    if (
      typeof payload.pid !== 'number' ||
      typeof payload.token !== 'string' ||
      typeof payload.createdAt !== 'number'
    ) {
      return undefined
    }
    return { pid: payload.pid, token: payload.token, createdAt: payload.createdAt }
  } catch {
    return undefined
  }
}

/**
 * Acquire an exclusive per-thread writer lock using an atomically created lock file.
 * A lock left by a dead local process is reclaimed; any live owner fails fast.
 */
export function acquireFileLock(path: string, threadID: string): FileLock {
  ensureDirectory(dirname(path))
  const token = randomBytes(16).toString('hex')

  const tryCreate = (): boolean => {
    try {
      const fd = openSync(path, 'wx', FILE_MODE)
      try {
        const payload: LockPayload = { pid: process.pid, token, createdAt: Date.now() }
        writeSync(fd, `${JSON.stringify(payload)}\n`)
        fsyncSync(fd)
      } finally {
        closeSync(fd)
      }
      return true
    } catch (error) {
      if (isErrno(error, 'EEXIST')) return false
      throw error
    }
  }

  if (!tryCreate()) {
    const existing = readLockPayload(path)
    if (existing && !processIsAlive(existing.pid)) {
      rmSync(path, { force: true })
      if (!tryCreate()) {
        const detail = existing ? `pid ${existing.pid}` : 'unknown owner'
        throw new TranscriptLockedError(threadID, detail)
      }
    } else {
      const detail = existing ? `pid ${existing.pid}` : 'unknown owner'
      throw new TranscriptLockedError(threadID, detail)
    }
  }

  let released = false
  return {
    path,
    token,
    release: () => {
      if (released) return
      released = true
      const current = readLockPayload(path)
      if (current?.token === token) rmSync(path, { force: true })
    },
  }
}

export function truncateFileDurable(path: string, length: number): void {
  const fd = openSync(path, 'r+')
  try {
    ftruncateSync(fd, length)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}
