import { describe, expect, it } from 'vitest'
import {
  NAVIGATION_SCROLL_STEP,
  navigationKeyIntent,
  planDisclosureNavigation,
} from '@/features/navigation/region-navigation'

describe('region navigation decisions', () => {
  it('maps arrows in both modes and Vim letters only when enabled', () => {
    expect(navigationKeyIntent('ArrowDown', false)).toBe('down')
    expect(navigationKeyIntent('ArrowLeft', false)).toBe('left')

    expect(navigationKeyIntent('j', false)).toBeNull()
    expect(navigationKeyIntent('h', false)).toBeNull()
    expect(navigationKeyIntent('j', true)).toBe('down')
    expect(navigationKeyIntent('k', true)).toBe('up')
    expect(navigationKeyIntent('h', true)).toBe('left')
    expect(navigationKeyIntent('l', true)).toBe('right')
    expect(navigationKeyIntent('x', true)).toBeNull()
  })

  it('only closes on Left and opens on Right', () => {
    expect(planDisclosureNavigation('left', true)).toEqual({
      action: 'collapse',
      consume: true,
    })
    expect(planDisclosureNavigation('left', false)).toEqual({
      action: 'none',
      consume: true,
    })
    expect(planDisclosureNavigation('right', false)).toEqual({
      action: 'expand',
      consume: true,
    })
    expect(planDisclosureNavigation('right', true)).toEqual({
      action: 'none',
      consume: true,
    })
  })

  it('uses one fixed, direction-symmetric scroll step', () => {
    expect(NAVIGATION_SCROLL_STEP).toBeGreaterThan(0)
  })
})
