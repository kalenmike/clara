import type { PanelHarnessLifecycle, PanelHarnessLifecycleReason } from '@clara/shared-types'

export type AdapterLifecycleDesired = 'running' | 'stopped'
export type AdapterLifecyclePhase = 'idle' | 'starting' | 'stopping'
export type AdapterLifecycleDispatch = 'none' | 'pending' | 'sent' | 'failed'

export type AdapterLifecycleRecord = {
  target: string
  desired: AdapterLifecycleDesired
  phase: AdapterLifecyclePhase
  attemptID?: string
  requestedAt: number
  deadlineAt?: number
  dispatch: AdapterLifecycleDispatch
  error?: PanelHarnessLifecycleReason
  errorMessage?: string
  errorAt?: number
  updatedAt: number
}

export type AdapterLifecycleObservation = {
  online: boolean
  harnessReachable?: boolean
}

export const ADAPTER_START_TIMEOUT_MS = 60_000
export const ADAPTER_STOP_TIMEOUT_MS = 60_000

export const LIFECYCLE_MESSAGES: Record<PanelHarnessLifecycleReason, string> = {
  start_failed: 'The start command failed.',
  start_timeout: 'The adapter did not connect in time.',
  connection_lost: 'The adapter disconnected while it should be running.',
  stop_failed: 'The stop command failed.',
  stop_timeout: 'The adapter stayed connected after stopping.',
  returned_after_stop: 'The adapter connected again after it was stopped.',
  harness_unreachable: 'The adapter is connected but its harness did not answer.',
}

export function lifecycleTarget(kind: string): string {
  return `local:${kind}`
}

/**
 * Derive what the panel and CLI show. The persisted record states what the
 * user asked for; observations decide whether that has happened yet.
 */
export function evaluateAdapterLifecycle(
  record: AdapterLifecycleRecord,
  observation: AdapterLifecycleObservation,
  now: number
): PanelHarnessLifecycle {
  const since = new Date(record.requestedAt).toISOString()

  if (record.desired === 'running') {
    if (observation.online) {
      if (observation.harnessReachable === false) {
        return error(record, 'harness_unreachable', since)
      }
      return { state: 'online', desired: 'running', since }
    }
    if (record.error && isStartError(record.error)) {
      return error(record, record.error, since, record.errorMessage)
    }
    if (record.phase === 'starting' && record.deadlineAt !== undefined) {
      if (now < record.deadlineAt) {
        return {
          state: 'starting',
          desired: 'running',
          since,
          deadlineAt: new Date(record.deadlineAt).toISOString(),
        }
      }
      return error(record, 'start_timeout', since)
    }
    return error(record, 'connection_lost', since)
  }

  if (!observation.online) {
    return { state: 'offline', desired: 'stopped', since }
  }
  if (record.phase === 'stopping') {
    if (record.error && isStopError(record.error)) {
      return error(record, record.error, since, record.errorMessage)
    }
    if (record.deadlineAt !== undefined && now < record.deadlineAt) {
      return {
        state: 'stopping',
        desired: 'stopped',
        since,
        deadlineAt: new Date(record.deadlineAt).toISOString(),
      }
    }
    return error(record, 'stop_timeout', since)
  }
  if (record.error && isStopError(record.error)) {
    return error(record, record.error, since, record.errorMessage)
  }
  return error(record, 'returned_after_stop', since)
}

/** Clear a completed transition so a later return is recognisably unexpected. */
export function settleAdapterLifecycle(
  record: AdapterLifecycleRecord,
  observation: AdapterLifecycleObservation,
  now: number
): AdapterLifecycleRecord {
  if (record.desired === 'running' && observation.online) {
    if (record.phase === 'idle' && !record.error) return record
    return {
      ...record,
      phase: 'idle',
      dispatch: 'none',
      error: undefined,
      errorMessage: undefined,
      errorAt: undefined,
      updatedAt: now,
    }
  }
  if (record.desired === 'stopped' && !observation.online) {
    if (record.phase === 'idle' && !record.error) return record
    return {
      ...record,
      phase: 'idle',
      deadlineAt: undefined,
      dispatch: 'none',
      error: undefined,
      errorMessage: undefined,
      errorAt: undefined,
      updatedAt: now,
    }
  }
  return record
}

function error(
  record: AdapterLifecycleRecord,
  reason: PanelHarnessLifecycleReason,
  since: string,
  message?: string
): PanelHarnessLifecycle {
  return {
    state: 'error',
    desired: record.desired,
    reason,
    message: message ?? LIFECYCLE_MESSAGES[reason],
    since,
  }
}

function isStartError(reason: PanelHarnessLifecycleReason): boolean {
  return reason === 'start_failed' || reason === 'start_timeout'
}

function isStopError(reason: PanelHarnessLifecycleReason): boolean {
  return reason === 'stop_failed' || reason === 'stop_timeout'
}
