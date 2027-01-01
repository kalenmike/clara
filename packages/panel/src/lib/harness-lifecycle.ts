import type {
  PanelHarness,
  PanelHarnessLifecycle,
  PanelHarnessLifecycleReason,
} from '@clara/shared-types'

/**
 * Plain-language copy for lifecycle failures. Mirrors the hub's own messages
 * so a failure reads the same wherever the panel or CLI describes it.
 */
export const HARNESS_LIFECYCLE_REASON_MESSAGES: Record<PanelHarnessLifecycleReason, string> = {
  start_failed: 'The start command failed.',
  start_timeout: 'The adapter did not connect in time.',
  connection_lost: 'The adapter disconnected while it should be running.',
  stop_failed: 'The stop command failed.',
  stop_timeout: 'The adapter stayed connected after stopping.',
  returned_after_stop: 'The adapter connected again after it was stopped.',
  harness_unreachable: 'The adapter is connected but its harness did not answer.',
}

type LifecycleInput = Pick<PanelHarness, 'lifecycle'>

/** The lifecycle state when the hub reports one; older hubs omit it. */
export function harnessLifecycleState(
  harness: LifecycleInput
): PanelHarnessLifecycle['state'] | undefined {
  return harness.lifecycle?.state
}

/**
 * Whether an adapter is actually online. Lifecycle is authoritative when the
 * hub reports it, so starting, stopping, error, and intentional offline never
 * count as online. Older hubs keep using the persisted flag.
 */
export function harnessIsOnline(harness: Pick<PanelHarness, 'online' | 'lifecycle'>): boolean {
  if (harness.lifecycle) return harness.lifecycle.state === 'online'
  return harness.online
}

/** A concise, reason-specific explanation for a lifecycle error. */
export function harnessLifecycleDetail(
  lifecycle: PanelHarnessLifecycle | undefined
): string | undefined {
  if (!lifecycle) return undefined
  const reason = lifecycle.reason ? HARNESS_LIFECYCLE_REASON_MESSAGES[lifecycle.reason] : undefined
  const message = lifecycle.message?.trim() || undefined
  if (reason && message && message !== reason) return `${reason} ${message}`
  return reason || message
}

/** The reason-specific copy for a lifecycle error, falling back to its message. */
export function harnessLifecycleErrorDetail(harness: LifecycleInput): string | undefined {
  if (harness.lifecycle?.state !== 'error') return undefined
  return harnessLifecycleDetail(harness.lifecycle)
}

export function harnessLifecycleErrorReason(
  harness: LifecycleInput
): PanelHarnessLifecycleReason | undefined {
  if (harness.lifecycle?.state !== 'error') return undefined
  return harness.lifecycle.reason
}
