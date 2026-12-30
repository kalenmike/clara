import { describe, expect, it } from 'vitest'
import {
  pendingReminderPushOutcome,
  REMINDER_NOTIFICATIONS_BLOCKED_MESSAGE,
  REMINDER_PUSH_UNAVAILABLE_MESSAGE,
  startReminderPush,
} from './usage-reminder-push'

const READY = {
  enabled: false,
  available: true,
  busy: false,
  error: null,
  reason: null,
  count: null as number | null,
}

describe('startReminderPush', () => {
  it('creates immediately when this browser or another target has push enabled', () => {
    expect(startReminderPush({ ...READY, enabled: true, available: false }, 'granted')).toEqual({
      action: 'create',
    })
    expect(startReminderPush({ ...READY, count: 1, available: false }, 'unsupported')).toEqual({
      action: 'create',
    })
  })

  it('asks the existing browser push flow to enable push on the first click', () => {
    expect(startReminderPush(READY, 'default')).toEqual({ action: 'enable' })
    expect(startReminderPush({ ...READY, busy: true }, 'default')).toEqual({ action: 'wait' })
  })

  it('returns an actionable message instead of enabling when the browser blocks it', () => {
    expect(startReminderPush(READY, 'denied')).toEqual({
      action: 'error',
      message: REMINDER_NOTIFICATIONS_BLOCKED_MESSAGE,
    })
    expect(
      startReminderPush(
        { ...READY, available: false, reason: 'Connect to the Clara home server.' },
        'default'
      )
    ).toEqual({ action: 'error', message: 'Connect to the Clara home server.' })
    expect(startReminderPush({ ...READY, available: false }, 'unsupported')).toEqual({
      action: 'error',
      message: 'This browser cannot show notifications for Clara here.',
    })
  })
})

describe('pendingReminderPushOutcome', () => {
  it('creates the reminder once browser push finishes enabling', () => {
    expect(pendingReminderPushOutcome({ ...READY, enabled: true }, 'granted')).toEqual({
      action: 'create',
    })
  })

  it('keeps waiting while the browser push flow is still busy', () => {
    expect(pendingReminderPushOutcome({ ...READY, busy: true }, 'default')).toEqual({
      action: 'wait',
    })
  })

  it('turns a failed enablement into a clear message', () => {
    expect(
      pendingReminderPushOutcome(
        { ...READY, error: 'Notification permission was not granted' },
        'default'
      )
    ).toEqual({ action: 'error', message: REMINDER_NOTIFICATIONS_BLOCKED_MESSAGE })
    expect(
      pendingReminderPushOutcome(
        { ...READY, error: 'The browser push service is unavailable.' },
        'granted'
      )
    ).toEqual({ action: 'error', message: 'The browser push service is unavailable.' })
    expect(pendingReminderPushOutcome(READY, 'default')).toEqual({
      action: 'error',
      message: REMINDER_PUSH_UNAVAILABLE_MESSAGE,
    })
  })

  it('reports the hub or browser reason when push is not available', () => {
    expect(
      pendingReminderPushOutcome(
        { ...READY, available: false, reason: 'Add Clara to your Home Screen first.' },
        'default'
      )
    ).toEqual({ action: 'error', message: 'Add Clara to your Home Screen first.' })
  })
})
