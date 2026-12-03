import { describe, expect, it } from 'vitest'
import { hasScrollOverflow, SCROLL_OVERFLOW_TOLERANCE } from './scroll-overflow'

describe('hasScrollOverflow', () => {
  it('ignores content that fits', () => {
    expect(hasScrollOverflow(200, 200)).toBe(false)
    expect(hasScrollOverflow(200, 240)).toBe(false)
  })

  it('ignores a sub-pixel overflow', () => {
    expect(hasScrollOverflow(200, 200 - SCROLL_OVERFLOW_TOLERANCE)).toBe(false)
  })

  it('reports content that exceeds the viewport', () => {
    expect(hasScrollOverflow(202, 200)).toBe(true)
    expect(hasScrollOverflow(400, 200)).toBe(true)
  })
})
