import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import {
  ATTENTION_DIM_DURATIONS_MS,
  attentionDimAt,
  attentionDimDurationLabel,
  attentionDimSchedule,
  isAttentionDimDuration,
  parseAttentionDimDuration,
} from '@/features/threads/attention-dim'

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

describe('Attention dim duration preference', () => {
  it('offers Off and whole-day choices from one day to thirty days', () => {
    expect(ATTENTION_DIM_DURATIONS_MS).toEqual([DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY])
    expect([0, ...ATTENTION_DIM_DURATIONS_MS].map(attentionDimDurationLabel)).toEqual([
      'Off',
      '1 day',
      '3 days',
      '1 week',
      '2 weeks',
      '30 days',
    ])
  })

  it('accepts only offered durations', () => {
    expect(parseAttentionDimDuration('0')).toBe(0)
    expect(parseAttentionDimDuration(String(7 * DAY))).toBe(7 * DAY)
    expect(parseAttentionDimDuration(null)).toBeNull()
    expect(parseAttentionDimDuration('')).toBeNull()
    expect(parseAttentionDimDuration(String(2 * DAY))).toBeNull()
    expect(isAttentionDimDuration('7 days')).toBe(false)
  })
})

describe('Attention dim schedule', () => {
  it('dims at the threshold and leaves disabled dimming empty', () => {
    const item = thread('a', { inboxed: 1_000, updated: 2_000 })

    expect(attentionDimAt(item, DAY)).toBe(1_000 + DAY)
    expect(attentionDimSchedule([item], DAY, 1_000 + DAY - 1)).toEqual({
      dimmed: new Set(),
      next: 1_000 + DAY,
    })
    expect(attentionDimSchedule([item], DAY, 1_000 + DAY)).toEqual({
      dimmed: new Set(['a']),
      next: null,
    })
    expect(attentionDimSchedule([item], 0, 1_000 + 30 * DAY)).toEqual({
      dimmed: new Set(),
      next: null,
    })
  })

  it('uses the hub Attention time rather than the last message time', () => {
    const item = thread('a', { inboxed: 10 * DAY, updated: 1_000 })
    const schedule = attentionDimSchedule([item], DAY, 11 * DAY)

    expect(schedule.dimmed).toEqual(new Set(['a']))
  })

  it('falls back to the last message time when an older hub omits inboxed', () => {
    const item = thread('a', { updated: 5 * DAY })

    expect(attentionDimAt(item, DAY)).toBe(6 * DAY)
  })

  it('ignores snoozed and archived rows', () => {
    const snoozed = thread('snoozed', { snoozed: true })
    const archived = thread('archived', { archived: 2_000 })

    expect(attentionDimAt(snoozed, DAY)).toBeNull()
    expect(attentionDimAt(archived, DAY)).toBeNull()
  })

  it('schedules only the nearest future boundary', () => {
    const schedule = attentionDimSchedule(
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
