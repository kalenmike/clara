import { describe, expect, it } from 'vitest'
import { findLiteralMatches } from '@/features/find/literal-search'

describe('findLiteralMatches', () => {
  it('returns nothing for an empty query', () => {
    expect(findLiteralMatches('needle', '')).toEqual([])
  })

  it('finds case-insensitive literal matches in order', () => {
    expect(findLiteralMatches('Needle and NEEDLE', 'needle')).toEqual([
      { start: 0, end: 6 },
      { start: 11, end: 17 },
    ])
  })

  it('treats regular expression characters literally', () => {
    const text = 'a.b axb a+b'
    expect(findLiteralMatches(text, 'a.b')).toEqual([{ start: 0, end: 3 }])
    expect(findLiteralMatches(text, 'a+b')).toEqual([{ start: 8, end: 11 }])
  })

  it('never overlaps matches', () => {
    expect(findLiteralMatches('aaa', 'aa')).toEqual([{ start: 0, end: 2 }])
  })
})
