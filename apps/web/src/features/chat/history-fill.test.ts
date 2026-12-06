import { describe, expect, it } from 'vitest'
import { AUTO_FILL_PAGE_LIMIT, nextFillStep, shouldOfferLoadOlder } from './history-fill'

describe('nextFillStep', () => {
  it('requests another page after a hidden-only page', () => {
    expect(
      nextFillStep({
        active: true,
        hasOlder: true,
        loading: false,
        pages: 1,
        visibleBefore: 3,
        visibleNow: 3,
      })
    ).toBe('request')
  })

  it('stops once the page added a visible row', () => {
    expect(
      nextFillStep({
        active: true,
        hasOlder: true,
        loading: false,
        pages: 1,
        visibleBefore: 3,
        visibleNow: 4,
      })
    ).toBe('stop')
  })

  it('stops when the pass is inactive, loading, or out of history', () => {
    const base = {
      active: true,
      hasOlder: true,
      loading: false,
      pages: 1,
      visibleBefore: 3,
      visibleNow: 3,
    }
    expect(nextFillStep({ ...base, active: false })).toBe('stop')
    expect(nextFillStep({ ...base, loading: true })).toBe('stop')
    expect(nextFillStep({ ...base, hasOlder: false })).toBe('stop')
  })

  it('stalls at the page limit so the manual row can take over', () => {
    expect(
      nextFillStep({
        active: true,
        hasOlder: true,
        loading: false,
        pages: AUTO_FILL_PAGE_LIMIT,
        visibleBefore: 3,
        visibleNow: 3,
      })
    ).toBe('stalled')
  })
})

describe('shouldOfferLoadOlder', () => {
  it('offers the row when the loaded rows fit the viewport', () => {
    expect(shouldOfferLoadOlder({ hasOlder: true, stalled: false, overflows: false })).toBe(true)
  })

  it('offers the row after a stall even when scrolling works', () => {
    expect(shouldOfferLoadOlder({ hasOlder: true, stalled: true, overflows: true })).toBe(true)
  })

  it('stays out of the way during healthy scroll pagination', () => {
    expect(shouldOfferLoadOlder({ hasOlder: true, stalled: false, overflows: true })).toBe(false)
  })

  it('disappears when no older page remains', () => {
    expect(shouldOfferLoadOlder({ hasOlder: false, stalled: true, overflows: false })).toBe(false)
  })
})
