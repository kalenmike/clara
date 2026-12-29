import { describe, expect, it } from 'vitest'
import { msUntilNextLocalDay, startOfLocalDay } from './local-day'

describe('startOfLocalDay', () => {
  it('snaps a timestamp to local midnight of the same day', () => {
    const timestamp = new Date(2026, 11, 29, 15, 30, 15, 500).getTime()
    expect(startOfLocalDay(timestamp)).toBe(new Date(2026, 11, 29).getTime())
  })

  it('keeps midnight on its own day', () => {
    const midnight = new Date(2026, 11, 29).getTime()
    expect(startOfLocalDay(midnight)).toBe(midnight)
  })
})

describe('msUntilNextLocalDay', () => {
  it('measures the delay to the next local midnight', () => {
    const timestamp = new Date(2026, 11, 29, 23, 30).getTime()
    expect(timestamp + msUntilNextLocalDay(timestamp)).toBe(new Date(2026, 11, 30).getTime())
  })

  it('returns a positive delay at midnight', () => {
    const midnight = new Date(2026, 11, 29).getTime()
    expect(midnight + msUntilNextLocalDay(midnight)).toBe(new Date(2026, 11, 30).getTime())
  })
})
