import { describe, expect, it } from 'vitest'
import { isScrollKey, wheelUpMovesTranscript } from './scroll-input'

describe('scroll input', () => {
  it('recognizes keys that scroll', () => {
    expect(isScrollKey('PageUp')).toBe(true)
    expect(isScrollKey('a')).toBe(false)
  })

  it('moves the transcript when nothing nested takes the wheel', () => {
    expect(wheelUpMovesTranscript(100, [])).toBe(true)
    expect(wheelUpMovesTranscript(100, [{ scrollTop: 0, scrollable: true }])).toBe(true)
    expect(wheelUpMovesTranscript(100, [{ scrollTop: 40, scrollable: false }])).toBe(true)
  })

  it('leaves the transcript alone when a nested box takes the wheel', () => {
    expect(wheelUpMovesTranscript(100, [{ scrollTop: 40, scrollable: true }])).toBe(false)
  })

  it('cannot move a transcript that is already at the top', () => {
    expect(wheelUpMovesTranscript(0, [])).toBe(false)
  })
})
