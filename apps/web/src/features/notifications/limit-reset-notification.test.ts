import { describe, expect, it } from 'vitest'
import { shouldShowLimitResetNotification, type NotificationPermissionState } from './notifier'

const BASE = {
  tag: 'clara:limit-reset:anthropic:seven_day',
  desktop: true,
  permission: 'granted' as NotificationPermissionState,
  pushActive: false,
}

describe('shouldShowLimitResetNotification', () => {
  it('shows an alert once per tag during the provider lifetime', () => {
    const seenTags = new Set<string>()

    expect(shouldShowLimitResetNotification({ ...BASE, seenTags })).toBe(true)
    expect(shouldShowLimitResetNotification({ ...BASE, seenTags })).toBe(false)
    expect(seenTags.has(BASE.tag)).toBe(true)
  })

  it('allows a different tag and keeps the earlier tags claimed', () => {
    const seenTags = new Set<string>()

    expect(shouldShowLimitResetNotification({ ...BASE, seenTags })).toBe(true)
    expect(
      shouldShowLimitResetNotification({
        ...BASE,
        seenTags,
        tag: 'clara:limit-reset:anthropic:five_hour',
      })
    ).toBe(true)
    expect(seenTags.size).toBe(2)
  })

  it('skips when desktop notifications are disabled', () => {
    const seenTags = new Set<string>()

    expect(shouldShowLimitResetNotification({ ...BASE, seenTags, desktop: false })).toBe(false)
    expect(seenTags.size).toBe(0)
  })

  it('skips when notification permission is not granted', () => {
    const seenTags = new Set<string>()

    expect(shouldShowLimitResetNotification({ ...BASE, seenTags, permission: 'default' })).toBe(
      false
    )
    expect(shouldShowLimitResetNotification({ ...BASE, seenTags, permission: 'denied' })).toBe(
      false
    )
    expect(seenTags.size).toBe(0)
  })

  it('skips when this client has an active Web Push subscription', () => {
    const seenTags = new Set<string>()

    expect(shouldShowLimitResetNotification({ ...BASE, seenTags, pushActive: true })).toBe(false)
    expect(seenTags.size).toBe(0)
  })
})
