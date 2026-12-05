import type { Key } from 'ink'
import { describe, expect, it } from 'vitest'
import type { SpaceSlot } from '../types.ts'
import { altCharacter, altSlotIndex, cycleSlotIndex } from './keys.ts'

function key(overrides: Partial<Key> = {}): Key {
  return {
    upArrow: false,
    downArrow: false,
    leftArrow: false,
    rightArrow: false,
    pageDown: false,
    pageUp: false,
    home: false,
    end: false,
    return: false,
    escape: false,
    ctrl: false,
    shift: false,
    tab: false,
    backspace: false,
    delete: false,
    meta: false,
    super: false,
    hyper: false,
    capsLock: false,
    numLock: false,
    ...overrides,
  }
}

function slot(index: number, filled: boolean, active = false): SpaceSlot {
  return {
    index,
    space: filled ? ({ id: `space-${index}` } as SpaceSlot['space']) : undefined,
    kind: null,
    running: 0,
    active,
  }
}

describe('altCharacter', () => {
  it('reads the legacy ESC-prefixed form and the Kitty form', () => {
    expect(altCharacter('\u001b1', key({ meta: true }))).toBe('1')
    expect(altCharacter('1', key({ meta: true }))).toBe('1')
    expect(altCharacter('H', key({ meta: true }))).toBe('h')
  })

  it('ignores plain keys, Ctrl+Alt, and multi-character input', () => {
    expect(altCharacter('1', key())).toBeUndefined()
    expect(altCharacter('1', key({ meta: true, ctrl: true }))).toBeUndefined()
    expect(altCharacter('ab', key({ meta: true }))).toBeUndefined()
  })
})

describe('altSlotIndex', () => {
  it('maps Alt+1 through Alt+5 to zero-based slots', () => {
    expect(altSlotIndex('\u001b1', key({ meta: true }))).toBe(0)
    expect(altSlotIndex('5', key({ meta: true }))).toBe(4)
  })

  it('ignores other digits and non-digit characters', () => {
    expect(altSlotIndex('6', key({ meta: true }))).toBeUndefined()
    expect(altSlotIndex('h', key({ meta: true }))).toBeUndefined()
    expect(altSlotIndex('1', key())).toBeUndefined()
  })
})

describe('cycleSlotIndex', () => {
  const slots = [slot(0, true, true), slot(1, false), slot(2, true), slot(3, false), slot(4, true)]

  it('moves forward and backward through filled slots only', () => {
    expect(cycleSlotIndex(slots, 1)).toBe(2)
    expect(cycleSlotIndex(slots, -1)).toBe(4)
  })

  it('wraps at both ends', () => {
    const atLast = slots.map((item) => ({ ...item, active: item.index === 4 }))
    expect(cycleSlotIndex(atLast, 1)).toBe(0)
    const atFirst = slots.map((item) => ({ ...item, active: item.index === 0 }))
    expect(cycleSlotIndex(atFirst, -1)).toBe(4)
  })

  it('picks an end slot when none is active', () => {
    const idle = slots.map((item) => ({ ...item, active: false }))
    expect(cycleSlotIndex(idle, 1)).toBe(0)
    expect(cycleSlotIndex(idle, -1)).toBe(4)
  })

  it('returns undefined without filled slots', () => {
    expect(cycleSlotIndex([], 1)).toBeUndefined()
    expect(cycleSlotIndex([slot(0, false)], -1)).toBeUndefined()
  })
})
