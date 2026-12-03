import { randomUUID } from 'node:crypto'
import type { ClaraPaths } from '../paths.ts'
import type { ServiceName } from '../ports.ts'
import {
  clearControlResult,
  readControlResult,
  writeControlRequest,
  type ControlAction,
  type ControlRequest,
  type ControlResult,
} from '../state/control.ts'
import { liveServicesState } from '../state/services.ts'
import { waitFor } from './probe.ts'

/** A control start may wait for one service at a time. */
const CONTROL_TIMEOUT_MS = 90_000
const CONTROL_POLL_MS = 100

export type ControlOptions = {
  timeoutMs?: number
  pollMs?: number
}

/**
 * Ask the running supervisor to start, stop, or restart services in place.
 * Throws when no supervisor is alive or when it stops answering.
 */
export async function controlServices(
  paths: ClaraPaths,
  action: ControlAction,
  services: readonly ServiceName[],
  options: ControlOptions = {}
): Promise<ControlResult> {
  if (services.length === 0) throw new Error('No services selected.')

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
    requestedBy: `cli ${process.pid}`,
  }

  // A result from an earlier request can never answer this one.
  clearControlResult(paths.controlResultFile)
  writeControlRequest(paths.controlRequestFile, request)

  const timeoutMs = options.timeoutMs ?? Math.max(CONTROL_TIMEOUT_MS, services.length * 65_000)
  const pollMs = options.pollMs ?? CONTROL_POLL_MS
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
}
