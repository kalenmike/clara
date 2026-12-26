import { describe, expect, it } from 'vitest'
import {
  estimateMissingFromSource,
  isCostDisplaySource,
  sourceFromEstimateMissing,
} from './cost-display'

describe('cost display storage mapping', () => {
  it('keeps the existing estimated value as the enabled switch', () => {
    expect(estimateMissingFromSource('estimated')).toBe(true)
    expect(estimateMissingFromSource('actual')).toBe(false)
  })

  it('stores the switch with the existing sync-compatible values', () => {
    expect(sourceFromEstimateMissing(true)).toBe('estimated')
    expect(sourceFromEstimateMissing(false)).toBe('actual')
  })

  it('rejects stored values outside the two supported choices', () => {
    expect(isCostDisplaySource('estimated')).toBe(true)
    expect(isCostDisplaySource('actual')).toBe(true)
    expect(isCostDisplaySource('unavailable')).toBe(false)
    expect(isCostDisplaySource(undefined)).toBe(false)
  })
})
