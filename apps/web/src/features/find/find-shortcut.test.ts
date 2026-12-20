import { describe, expect, it } from 'vitest'
import {
  cycleMatchIndex,
  findNavigation,
  isFindShortcut,
  type FindKeyEvent,
} from '@/features/find/find-shortcut'

function keyEvent(overrides: Partial<FindKeyEvent> = {}): FindKeyEvent {
  return {
    key: 'f',
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    defaultPrevented: false,
    isComposing: false,
    ...overrides,
  }
}

describe('isFindShortcut', () => {
  it('accepts Ctrl+F and Command+F', () => {
    expect(isFindShortcut(keyEvent())).toBe(true)
    expect(isFindShortcut(keyEvent({ key: 'F', ctrlKey: false, metaKey: true }))).toBe(true)
  })

  it('rejects modified, already-handled, composing, and unrelated keys', () => {
    expect(isFindShortcut(keyEvent({ ctrlKey: false }))).toBe(false)
    expect(isFindShortcut(keyEvent({ altKey: true }))).toBe(false)
    expect(isFindShortcut(keyEvent({ shiftKey: true }))).toBe(false)
    expect(isFindShortcut(keyEvent({ defaultPrevented: true }))).toBe(false)
    expect(isFindShortcut(keyEvent({ isComposing: true }))).toBe(false)
    expect(isFindShortcut(keyEvent({ key: 'g' }))).toBe(false)
  })
})

describe('findNavigation', () => {
  it('maps Enter to next and Shift+Enter to previous', () => {
    expect(findNavigation('Enter', false)).toBe('next')
    expect(findNavigation('Enter', true)).toBe('previous')
    expect(findNavigation('Escape', false)).toBeNull()
  })
})

describe('cycleMatchIndex', () => {
  it('wraps in both directions', () => {
    expect(cycleMatchIndex(0, 3, 'next')).toBe(1)
    expect(cycleMatchIndex(2, 3, 'next')).toBe(0)
    expect(cycleMatchIndex(0, 3, 'previous')).toBe(2)
    expect(cycleMatchIndex(1, 3, 'previous')).toBe(0)
  })

  it('enters the matches from the matching edge and handles an empty set', () => {
    expect(cycleMatchIndex(-1, 3, 'next')).toBe(0)
    expect(cycleMatchIndex(-1, 3, 'previous')).toBe(2)
    expect(cycleMatchIndex(0, 0, 'next')).toBe(-1)
    expect(cycleMatchIndex(-1, 0, 'previous')).toBe(-1)
  })
})
