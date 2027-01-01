import type {
  PanelHarnessLifecycle,
  PanelHarnessLifecycleReason,
  PanelHarnessLifecycleState,
} from '@clara/shared-types'
import { green, red, yellow } from '../ui/color.ts'
import { formatDuration } from '../ui/index.ts'
import { symbols } from '../ui/symbols.ts'

const STATES: readonly PanelHarnessLifecycleState[] = [
  'online',
  'offline',
  'starting',
  'stopping',
  'error',
]

const REASONS: readonly PanelHarnessLifecycleReason[] = [
  'start_failed',
  'start_timeout',
  'connection_lost',
  'stop_failed',
  'stop_timeout',
  'returned_after_stop',
  'harness_unreachable',
]

export const ADAPTER_LIFECYCLE_LABELS: Record<PanelHarnessLifecycleState, string> = {
  online: 'Online',
  offline: 'Offline',
  starting: 'Starting',
  stopping: 'Stopping',
  error: 'Error',
}

export const ADAPTER_LIFECYCLE_REASON_MESSAGES: Record<PanelHarnessLifecycleReason, string> = {
  start_failed: 'The start command failed.',
  start_timeout: 'The adapter did not connect in time.',
  connection_lost: 'The adapter disconnected while it should be running.',
  stop_failed: 'The stop command failed.',
  stop_timeout: 'The adapter stayed connected after stopping.',
  returned_after_stop: 'The adapter connected again after it was stopped.',
  harness_unreachable: 'The adapter is connected but its harness did not answer.',
}

export function adapterLifecycleMessage(
  lifecycle: Pick<PanelHarnessLifecycle, 'reason' | 'message'>
): string | undefined {
  if (lifecycle.message !== undefined) return lifecycle.message
  return lifecycle.reason ? ADAPTER_LIFECYCLE_REASON_MESSAGES[lifecycle.reason] : undefined
}

/** Validate a lifecycle object from a hub status response before using it. */
export function normalizeAdapterLifecycle(value: unknown): PanelHarnessLifecycle | undefined {
  if (!isRecord(value)) return undefined
  if (!isLifecycleState(value.state)) return undefined
  if (value.desired !== 'running' && value.desired !== 'stopped') return undefined
  if (typeof value.since !== 'string') return undefined
  if (value.reason !== undefined && !isLifecycleReason(value.reason)) return undefined
  if (value.message !== undefined && typeof value.message !== 'string') return undefined
  if (value.deadlineAt !== undefined && typeof value.deadlineAt !== 'string') return undefined
  return {
    state: value.state,
    desired: value.desired,
    since: value.since,
    ...(value.reason !== undefined ? { reason: value.reason } : {}),
    ...(value.message !== undefined ? { message: value.message } : {}),
    ...(value.deadlineAt !== undefined ? { deadlineAt: value.deadlineAt } : {}),
  }
}

export function adapterLifecycleLabel(lifecycle: Pick<PanelHarnessLifecycle, 'state'>): string {
  return ADAPTER_LIFECYCLE_LABELS[lifecycle.state]
}

/** Colored status cell. Offline stays neutral; Error is always identifiable. */
export function adapterLifecycleCell(lifecycle: Pick<PanelHarnessLifecycle, 'state'>): string {
  if (lifecycle.state === 'online') return `${green(symbols.dot)} ${green('Online')}`
  if (lifecycle.state === 'offline') return `${symbols.idle} Offline`
  if (lifecycle.state === 'starting') return `${yellow(symbols.warn)} ${yellow('Starting')}`
  if (lifecycle.state === 'stopping') return `${yellow(symbols.warn)} ${yellow('Stopping')}`
  return `${red(symbols.fail)} ${red('Error')}`
}

/** Expanded line naming the reason, message, and any deadline or waiting time. */
export function adapterLifecycleDetailLine(
  kind: string,
  lifecycle: PanelHarnessLifecycle,
  nowMs = Date.now()
): string | undefined {
  const details: string[] = []
  if (lifecycle.reason !== undefined) details.push(lifecycle.reason)
  const message = adapterLifecycleMessage(lifecycle)
  if (message !== undefined && message !== lifecycle.reason) {
    details.push(message)
  }
  const deadline = adapterLifecycleDeadlineText(lifecycle, nowMs)
  if (details.length === 0 && deadline === undefined) return undefined
  const label = adapterLifecycleLabel(lifecycle)
  const reason = details.length > 0 ? ` — ${details.join(': ')}` : ''
  const waiting = deadline !== undefined ? `${details.length > 0 ? '; ' : ' — '}${deadline}` : ''
  return `${kind}: ${label}${reason}${waiting}`
}

export function adapterLifecycleDeadlineText(
  lifecycle: Pick<PanelHarnessLifecycle, 'state' | 'deadlineAt'>,
  nowMs = Date.now()
): string | undefined {
  if (lifecycle.deadlineAt === undefined) return undefined
  const waiting = lifecycle.state === 'starting' || lifecycle.state === 'stopping'
  const deadlineMs = Date.parse(lifecycle.deadlineAt)
  if (!Number.isFinite(deadlineMs)) {
    return `${waiting ? 'waiting until' : 'deadline'} ${lifecycle.deadlineAt}`
  }
  const remaining = Math.max(0, deadlineMs - nowMs)
  if (waiting || remaining > 0) {
    return `waiting until ${lifecycle.deadlineAt} (${formatDuration(remaining)} remaining)`
  }
  return `deadline ${lifecycle.deadlineAt}`
}

function isLifecycleState(value: unknown): value is PanelHarnessLifecycleState {
  return typeof value === 'string' && (STATES as readonly string[]).includes(value)
}

function isLifecycleReason(value: unknown): value is PanelHarnessLifecycleReason {
  return typeof value === 'string' && (REASONS as readonly string[]).includes(value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
