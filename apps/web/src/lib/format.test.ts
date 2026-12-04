import { describe, expect, it } from 'vitest'
import { truncatePathStart } from './format'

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
