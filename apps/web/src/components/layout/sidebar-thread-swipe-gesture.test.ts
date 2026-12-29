import { describe, expect, it } from 'vitest'
import {
  MAX_OVERSCROLL,
  SWIPE_ACTION_WIDTH,
  clampSwipeReveal,
  resolveSwipeAxis,
  resolveSwipeOpen,
  resolveSwipePointerDown,
  swipeRevealForDrag,
} from './sidebar-thread-swipe-gesture'

describe('sidebar thread swipe gesture decisions', () => {
  it('starts only from a primary touch and cancels when another touch begins', () => {
    expect(
      resolveSwipePointerDown({
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        activePointerId: null,
      })
    ).toBe('ignore')
    expect(
      resolveSwipePointerDown({
        pointerType: 'pen',
        isPrimary: true,
        button: 0,
        activePointerId: null,
      })
    ).toBe('ignore')
    expect(
      resolveSwipePointerDown({
        pointerType: 'touch',
        isPrimary: true,
        button: 0,
        activePointerId: null,
      })
    ).toBe('start')
    expect(
      resolveSwipePointerDown({
        pointerType: 'touch',
        isPrimary: true,
        button: 0,
        activePointerId: 7,
      })
    ).toBe('cancel')
    expect(
      resolveSwipePointerDown({
        pointerType: 'touch',
        isPrimary: false,
        button: 0,
        activePointerId: null,
      })
    ).toBe('ignore')
    expect(
      resolveSwipePointerDown({
        pointerType: 'touch',
        isPrimary: true,
        button: 2,
        activePointerId: null,
      })
    ).toBe('ignore')
  })

  it('waits for movement, then locks horizontal only when it beats vertical', () => {
    expect(resolveSwipeAxis(3, 2)).toBe('pending')
    expect(resolveSwipeAxis(-10, 4)).toBe('horizontal')
    expect(resolveSwipeAxis(-4, 10)).toBe('abandoned')
    expect(resolveSwipeAxis(10, 10)).toBe('abandoned')
    expect(resolveSwipeAxis(-12, 0)).toBe('horizontal')
  })

  it('follows the finger from the current position with clamping', () => {
    expect(swipeRevealForDrag({ startReveal: 0, deltaX: -30 })).toBe(30)
    expect(swipeRevealForDrag({ startReveal: 0, deltaX: 30 })).toBe(0)
    expect(swipeRevealForDrag({ startReveal: SWIPE_ACTION_WIDTH, deltaX: 20 })).toBe(52)
    expect(swipeRevealForDrag({ startReveal: SWIPE_ACTION_WIDTH, deltaX: -20 })).toBe(
      SWIPE_ACTION_WIDTH + 5
    )
  })

  it('resists past the action width and never exceeds the modest overscroll', () => {
    expect(clampSwipeReveal(-10)).toBe(0)
    expect(clampSwipeReveal(SWIPE_ACTION_WIDTH)).toBe(SWIPE_ACTION_WIDTH)
    expect(clampSwipeReveal(SWIPE_ACTION_WIDTH + 16)).toBeGreaterThan(SWIPE_ACTION_WIDTH)
    expect(clampSwipeReveal(SWIPE_ACTION_WIDTH + 16)).toBeLessThan(SWIPE_ACTION_WIDTH + 16)
    expect(clampSwipeReveal(SWIPE_ACTION_WIDTH + 1000)).toBe(SWIPE_ACTION_WIDTH + MAX_OVERSCROLL)
  })

  it('snaps by distance unless a quick flick decides the direction', () => {
    expect(resolveSwipeOpen({ reveal: SWIPE_ACTION_WIDTH / 2 - 1, velocityX: 0 })).toBe(false)
    expect(resolveSwipeOpen({ reveal: SWIPE_ACTION_WIDTH / 2, velocityX: 0 })).toBe(true)
    expect(resolveSwipeOpen({ reveal: 4, velocityX: -0.5 })).toBe(true)
    expect(resolveSwipeOpen({ reveal: SWIPE_ACTION_WIDTH - 4, velocityX: 0.5 })).toBe(false)
  })
})
