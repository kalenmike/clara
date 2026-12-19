import { randomUUID } from 'node:crypto'
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'
import {
  clearControlResult,
  readControlResult,
  writeControlRequest,
  type ControlAction,
  type ControlRequest,
  type ControlResult,
} from './mailbox.ts'
import { liveServicesState, processAlive, type ServiceName } from './services.ts'

/** A control start may wait for one service at a time. */
const CONTROL_TIMEOUT_MS = 90_000
const CONTROL_POLL_MS = 100

export type ControlOptions = {
  timeoutMs?: number
  pollMs?: number
  /** How long a concurrent CLI request waits for the mailbox lock. */
  lockTimeoutMs?: number
  /** Labels the request in the supervisor mailbox. */
  requestedBy?: string
}

type ControlPaths = {
  stateFile: string
  controlRequestFile: string
  controlResultFile: string
}

/**
 * Ask the running supervisor to start, stop, or restart services in place.
 * Throws when no supervisor is alive or when it stops answering. Concurrent
 * CLI invocations are serialized through a lock so one request never
 * overwrites another's mailbox.
 */
export async function controlServices(
  paths: ControlPaths,
  action: ControlAction,
  services: readonly ServiceName[],
  options: ControlOptions = {}
): Promise<ControlResult> {
  if (services.length === 0) throw new Error('No services selected.')

  const timeoutMs = options.timeoutMs ?? Math.max(CONTROL_TIMEOUT_MS, services.length * 65_000)
  const pollMs = options.pollMs ?? CONTROL_POLL_MS
  const lockTimeoutMs = options.lockTimeoutMs ?? Math.max(timeoutMs, 30_000)
  return withControlLock(`${paths.controlRequestFile}.lock`, lockTimeoutMs, pollMs, async () => {
    const state = liveServicesState(paths.stateFile)
    if (!state) throw new Error('The Clara stack is not running.')

    const id = randomUUID()
    const request: ControlRequest = {
      schemaVersion: 1,
      id,
      supervisorPid: state.supervisor.pid,
      action,
      services: [...services],
      requestedAt: new Date().toISOString(),
      requestedBy: options.requestedBy ?? `cli ${process.pid}`,
    }

    // A result from an earlier request can never answer this one.
    clearControlResult(paths.controlResultFile)
    writeControlRequest(paths.controlRequestFile, request)

    const answered = await waitFor(
      () => readControlResult(paths.controlResultFile)?.id === id,
      timeoutMs,
      pollMs
    )
    if (!answered) {
      if (!liveServicesState(paths.stateFile)) {
        throw new Error('The Clara stack stopped before it applied the request.')
      }
      throw new Error('The Clara stack did not answer the request. Try again.')
    }

    const result = readControlResult(paths.controlResultFile)
    if (!result) throw new Error('The Clara stack did not answer the request. Try again.')
    return result
  })
}

async function withControlLock<T>(
  file: string,
  timeoutMs: number,
  pollMs: number,
  run: () => Promise<T>
): Promise<T> {
  const token = `${process.pid}:${randomUUID()}`
  const deadline = Date.now() + timeoutMs
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  while (true) {
    try {
      const fd = openSync(file, 'wx', 0o600)
      try {
        writeFileSync(fd, token)
      } finally {
        closeSync(fd)
      }
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      if (discardStaleLock(file)) continue
      if (Date.now() >= deadline) {
        throw new Error('Another Clara control request is still running.', { cause: error })
      }
      await sleep(pollMs)
    }
  }
  try {
    return await run()
  } finally {
    releaseControlLock(file, token)
  }
}

function discardStaleLock(file: string): boolean {
  try {
    const raw = readFileSync(file, 'utf8').trim()
    const [pidText] = raw.split(':')
    const pid = Number.parseInt(pidText ?? '', 10)
    if (Number.isInteger(pid) && pid > 0) {
      if (processAlive(pid)) return false
      rmSync(file, { force: true })
      return true
    }
    // An empty lock is probably being written right now; only reclaim it later.
    if (Date.now() - statSync(file).mtimeMs < 30_000) return false
    rmSync(file, { force: true })
    return true
  } catch {
    return false
  }
}

function releaseControlLock(file: string, token: string): void {
  try {
    if (readFileSync(file, 'utf8').trim() === token) rmSync(file, { force: true })
  } catch {
    // Already removed.
  }
}

async function waitFor(check: () => boolean, timeoutMs: number, pollMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (check()) return true
    await sleep(pollMs)
  }
  return false
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
