import type { ClaraPushState } from '@clara/sdk-react'
import type { NotificationPermissionState } from '@/features/notifications/notifier'

export const REMINDER_NOTIFICATIONS_BLOCKED_MESSAGE =
  'Allow notifications for Clara in your browser settings, then try again.'
export const REMINDER_PUSH_UNAVAILABLE_MESSAGE =
  'Push notifications could not be enabled. Check your browser settings and try again.'
const REMINDER_NOTIFICATIONS_UNSUPPORTED_MESSAGE =
  'This browser cannot show notifications for Clara here.'

type ReminderPushState = Pick<
  ClaraPushState,
  'enabled' | 'available' | 'busy' | 'error' | 'reason' | 'count'
>

export type ReminderPushStart =
  | { action: 'create' }
  | { action: 'enable' }
  | { action: 'wait' }
  | { action: 'error'; message: string }

export type ReminderPushOutcome =
  { action: 'create' } | { action: 'wait' } | { action: 'error'; message: string }

function hasPushTarget(push: ReminderPushState): boolean {
  return push.enabled || (push.count ?? 0) > 0
}

function pushFailureMessage(
  push: ReminderPushState,
  permission: NotificationPermissionState
): string {
  if (permission === 'denied') return REMINDER_NOTIFICATIONS_BLOCKED_MESSAGE
  if (permission === 'unsupported') {
    return push.reason ?? REMINDER_NOTIFICATIONS_UNSUPPORTED_MESSAGE
  }
  if (push.error) {
    return /permission/i.test(push.error) ? REMINDER_NOTIFICATIONS_BLOCKED_MESSAGE : push.error
  }
  return push.reason ?? REMINDER_PUSH_UNAVAILABLE_MESSAGE
}

/**
 * What the first reminder click needs from the browser's push state. Enabling
 * push only asks the browser when it can actually do so; every blocked path
 * returns the action the person can take instead of failing silently.
 */
export function startReminderPush(
  push: ReminderPushState,
  permission: NotificationPermissionState
): ReminderPushStart {
  if (hasPushTarget(push)) return { action: 'create' }
  if (permission === 'denied') {
    return { action: 'error', message: REMINDER_NOTIFICATIONS_BLOCKED_MESSAGE }
  }
  if (permission === 'unsupported') {
    return {
      action: 'error',
      message: push.reason ?? REMINDER_NOTIFICATIONS_UNSUPPORTED_MESSAGE,
    }
  }
  if (!push.available) {
    return {
      action: 'error',
      message: push.reason ?? push.error ?? REMINDER_PUSH_UNAVAILABLE_MESSAGE,
    }
  }
  if (push.busy) return { action: 'wait' }
  return { action: 'enable' }
}

/** Decide whether a pending browser push enablement succeeded or needs an action. */
export function pendingReminderPushOutcome(
  push: ReminderPushState,
  permission: NotificationPermissionState
): ReminderPushOutcome {
  if (hasPushTarget(push)) return { action: 'create' }
  if (push.busy) return { action: 'wait' }
  return { action: 'error', message: pushFailureMessage(push, permission) }
}
