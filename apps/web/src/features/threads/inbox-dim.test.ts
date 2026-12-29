import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import {
  INBOX_DIM_DURATIONS_MS,
  inboxDimAt,
  inboxDimDurationLabel,
  inboxDimSchedule,
  isInboxDimDuration,
  parseInboxDimDuration,
} from '@/features/threads/inbox-dim'

const DAY = 24 * 60 * 60_000

function thread(
  id: string,
  options: { inboxed?: number; updated?: number; snoozed?: boolean; archived?: number } = {}
): ClaraThread {
  const updated = options.updated ?? 1_000
  return {
    id,
    harnessProjectID: 'harness-project',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: {
      created: updated,
      updated,
      ...(options.inboxed !== undefined ? { inboxed: options.inboxed } : {}),
      ...(options.archived !== undefined ? { archived: options.archived } : {}),
    },
    location: { directory: '/work' },
    ...(options.snoozed ? { metadata: { snoozed: true } } : {}),
  } as ClaraThread
}

describe('Inbox dim duration preference', () => {
  it('offers Off and whole-day choices from one day to thirty days', () => {
    expect(INBOX_DIM_DURATIONS_MS).toEqual([DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY])
    expect([0, ...INBOX_DIM_DURATIONS_MS].map(inboxDimDurationLabel)).toEqual([
      'Off',
      '1 day',
      '3 days',
      '1 week',
      '2 weeks',
      '30 days',
    ])
  })

  it('accepts only offered durations', () => {
    expect(parseInboxDimDuration('0')).toBe(0)
    expect(parseInboxDimDuration(String(7 * DAY))).toBe(7 * DAY)
    expect(parseInboxDimDuration(null)).toBeNull()
    expect(parseInboxDimDuration('')).toBeNull()
    expect(parseInboxDimDuration(String(2 * DAY))).toBeNull()
    expect(isInboxDimDuration('7 days')).toBe(false)
  })
})

describe('Inbox dim schedule', () => {
  it('dims at the threshold and leaves disabled dimming empty', () => {
    const item = thread('a', { inboxed: 1_000, updated: 2_000 })

    expect(inboxDimAt(item, DAY)).toBe(1_000 + DAY)
    expect(inboxDimSchedule([item], DAY, 1_000 + DAY - 1)).toEqual({
      dimmed: new Set(),
      next: 1_000 + DAY,
    })
    expect(inboxDimSchedule([item], DAY, 1_000 + DAY)).toEqual({
      dimmed: new Set(['a']),
      next: null,
    })
    expect(inboxDimSchedule([item], 0, 1_000 + 30 * DAY)).toEqual({
      dimmed: new Set(),
      next: null,
    })
  })

  it('uses the hub Inbox time rather than the last message time', () => {
    const item = thread('a', { inboxed: 10 * DAY, updated: 1_000 })
    const schedule = inboxDimSchedule([item], DAY, 11 * DAY)

    expect(schedule.dimmed).toEqual(new Set(['a']))
  })

  it('falls back to the last message time when an older hub omits inboxed', () => {
    const item = thread('a', { updated: 5 * DAY })

    expect(inboxDimAt(item, DAY)).toBe(6 * DAY)
  })

  it('ignores snoozed and archived rows', () => {
    const snoozed = thread('snoozed', { snoozed: true })
    const archived = thread('archived', { archived: 2_000 })

    expect(inboxDimAt(snoozed, DAY)).toBeNull()
    expect(inboxDimAt(archived, DAY)).toBeNull()
  })

  it('schedules only the nearest future boundary', () => {
    const schedule = inboxDimSchedule(
      [
        thread('later', { inboxed: 3_000 }),
        thread('soon', { inboxed: 1_000 }),
        thread('already', { inboxed: 0 }),
      ],
      DAY,
      DAY + 1
    )

    expect(schedule.dimmed).toEqual(new Set(['already']))
    expect(schedule.next).toBe(1_000 + DAY)
  })
})
