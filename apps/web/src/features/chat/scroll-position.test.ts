import { describe, expect, it } from 'vitest'
import { isScrolledToBottom, SCROLL_BOTTOM_TOLERANCE } from './scroll-position'

describe('isScrolledToBottom', () => {
  it('treats content that fits the viewport as at the bottom', () => {
    expect(isScrolledToBottom(200, 0, 200)).toBe(true)
    expect(isScrolledToBottom(120, 0, 200)).toBe(true)
  })

  it('is true when the view sits at the end', () => {
    expect(isScrolledToBottom(800, 600, 200)).toBe(true)
  })

  it('accepts a sub-pixel gap', () => {
    const gap = SCROLL_BOTTOM_TOLERANCE
    expect(isScrolledToBottom(800, 600 - gap, 200)).toBe(true)
  })

  it('is false once the view leaves the bottom', () => {
    const gap = SCROLL_BOTTOM_TOLERANCE + 1
    expect(isScrolledToBottom(800, 600 - gap, 200)).toBe(false)
    expect(isScrolledToBottom(800, 0, 200)).toBe(false)
  })

  it('is false when content grows below a pinned view', () => {
    expect(isScrolledToBottom(900, 600, 200)).toBe(false)
  })
})
