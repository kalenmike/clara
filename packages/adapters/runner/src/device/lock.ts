import { rmSync } from 'node:fs'
import {
  createJsonFile,
  deviceLockPath,
  isAlive,
  readJson,
  statSafe,
  writeJsonAtomic,
} from './paths.ts'
import type { DeviceLock } from './types.ts'

/** A partial or unreadable lock is only reclaimed after this grace period. */
export const UNREADABLE_LOCK_STALE_MS = 5_000

export type ClaimDeviceLockInput = {
  owner: string
  adapter: string
  pid?: number
  childPid?: number
}

export function readDeviceLock(env: NodeJS.ProcessEnv = process.env): DeviceLock | undefined {
  const parsed = readJson(deviceLockPath(env))
  if (!parsed || typeof parsed !== 'object') return undefined
  const entry = parsed as {
    pid?: unknown
    owner?: unknown
    adapter?: unknown
    childPid?: unknown
    startedAt?: unknown
    heartbeatAt?: unknown
  }
  if (typeof entry.pid !== 'number' || typeof entry.owner !== 'string') return undefined
  const startedAt = typeof entry.startedAt === 'number' ? entry.startedAt : 0
  return {
    pid: entry.pid,
    owner: entry.owner,
    adapter: typeof entry.adapter === 'string' ? entry.adapter : '',
    ...(typeof entry.childPid === 'number' ? { childPid: entry.childPid } : {}),
    startedAt,
    heartbeatAt: typeof entry.heartbeatAt === 'number' ? entry.heartbeatAt : startedAt,
  }
}

/**
 * Claim the machine lock atomically. A lock whose owner pid is dead (or an
 * unreadable file older than the grace period) is reclaimed exactly once.
 */
export function claimDeviceLock(
  env: NodeJS.ProcessEnv,
  input: ClaimDeviceLockInput
): DeviceLock | undefined {
  const path = deviceLockPath(env)
  for (let attempt = 0; attempt < 2; attempt++) {
    const now = Date.now()
    const lock: DeviceLock = {
      pid: input.pid ?? process.pid,
      owner: input.owner,
      adapter: input.adapter,
      ...(input.childPid !== undefined ? { childPid: input.childPid } : {}),
      startedAt: now,
      heartbeatAt: now,
    }
    if (createJsonFile(path, lock)) return lock

    const current = readDeviceLock(env)
    if (current) {
      if (current.owner === input.owner) {
        return refreshDeviceLock(env, input.owner, input.childPid) ?? current
      }
      if (isAlive(current.pid)) return undefined
      rmSync(path, { force: true })
      continue
    }

    // The file exists but is unreadable: probably a claim still being written.
    const stat = statSafe(path)
    if (!stat) continue
    if (Date.now() - stat.mtimeMs < UNREADABLE_LOCK_STALE_MS) return undefined
    rmSync(path, { force: true })
  }
  return undefined
}

export function refreshDeviceLock(
  env: NodeJS.ProcessEnv,
  owner: string,
  childPid?: number
): DeviceLock | undefined {
  const current = readDeviceLock(env)
  if (!current || current.owner !== owner) return undefined
  const lock: DeviceLock = {
    ...current,
    ...(childPid !== undefined ? { childPid } : {}),
    heartbeatAt: Date.now(),
  }
  writeJsonAtomic(deviceLockPath(env), lock)
  return lock
}

export function releaseDeviceLock(env: NodeJS.ProcessEnv, owner: string): void {
  if (!ownsDeviceLock(env, owner)) return
  rmSync(deviceLockPath(env), { force: true })
}

export function ownsDeviceLock(env: NodeJS.ProcessEnv = process.env, owner: string): boolean {
  return readDeviceLock(env)?.owner === owner
}
