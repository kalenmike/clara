import { describe, expect, it } from 'vitest'
import { formatCompactAge, formatDurationMs, truncatePathStart } from './format'

describe('truncatePathStart', () => {
  it('leaves a path that fits unchanged', () => {
    expect(truncatePathStart('../worktrees/feature')).toBe('../worktrees/feature')
  })

  it('keeps the last segments and elides the start', () => {
    expect(truncatePathStart('/home/me/clara-worktrees/feature-name', 30)).toBe(
      '…/clara-worktrees/feature-name'
    )
  })

  it('always keeps the final segment visible', () => {
    expect(truncatePathStart('/home/me/a/very-long-feature-name', 24)).toBe(
      '…/very-long-feature-name'
    )
  })

  it('trims an oversized final segment from its own start', () => {
    expect(truncatePathStart('/home/me/a-very-long-feature-name', 12)).toBe('…eature-name')
  })
})

describe('formatCompactAge', () => {
  it.each([
    [10_000, 'now'],
    [2 * 60_000, '2m'],
    [3 * 3_600_000, '3h'],
    [2 * 86_400_000, '2d'],
  ])('shortens an age of %i ms to %s', (age, label) => {
    expect(formatCompactAge(Date.now() - age)).toBe(label)
  })
})

describe('formatDurationMs', () => {
  it.each([
    [500, '500ms'],
    [7_000, '7.0s'],
    [119_900, '1m 59s'],
    [2 * 3_600_000 + 15 * 60_000, '2h 15m'],
  ])('formats %i ms as %s', (ms, label) => {
    expect(formatDurationMs(ms)).toBe(label)
  })
})
