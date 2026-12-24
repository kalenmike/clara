import { describe, expect, it } from 'vitest'
import { canPourRain, canSwipeRain, isOnScrollbar } from '@/components/start/matrix-rain-zones'

function element(mark: string | null, control = false): Element {
  return {
    closest: (selector: string) => {
      if (selector === '[data-rain]') return mark ? { getAttribute: () => mark } : null
      return control ? {} : null
    },
  } as unknown as Element
}

const root = { contains: () => true } as unknown as Element

describe('rain zones', () => {
  it('swipes and pours in open space', () => {
    expect(canSwipeRain(element(null), root)).toBe(true)
    expect(canPourRain(element(null), root)).toBe(true)
  })

  it('ignores the pointer over messages and tools', () => {
    expect(canSwipeRain(element('none'), root)).toBe(false)
    expect(canPourRain(element('none'), root)).toBe(false)
  })

  it('swipes but never pours over placeholder content and controls', () => {
    expect(canSwipeRain(element('swipe'), root)).toBe(true)
    expect(canPourRain(element('swipe'), root)).toBe(false)
    expect(canPourRain(element(null, true), root)).toBe(false)
  })

  it('ignores everything outside the center view', () => {
    const elsewhere = { contains: () => false } as unknown as Element
    expect(canSwipeRain(element(null), elsewhere)).toBe(false)
    expect(canSwipeRain(null, root)).toBe(false)
  })

  it('tells the scrollbar from the content beside it', () => {
    const scroller = {
      getBoundingClientRect: () => ({ left: 100 }),
      clientLeft: 0,
      clientWidth: 500,
    } as unknown as Element
    expect(isOnScrollbar(scroller, 599)).toBe(false)
    expect(isOnScrollbar(scroller, 605)).toBe(true)
  })
})
