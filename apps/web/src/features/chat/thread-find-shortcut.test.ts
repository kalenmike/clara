import { describe, expect, it } from 'vitest'
import {
  cycleMatchIndex,
  isThreadFindShortcut,
  threadFindNavigation,
  type ThreadFindKeyEvent,
} from '@/features/chat/thread-find-shortcut'

function keyEvent(overrides: Partial<ThreadFindKeyEvent> = {}): ThreadFindKeyEvent {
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

describe('isThreadFindShortcut', () => {
  it('accepts Ctrl+F and Command+F', () => {
    expect(isThreadFindShortcut(keyEvent())).toBe(true)
    expect(isThreadFindShortcut(keyEvent({ key: 'F', ctrlKey: false, metaKey: true }))).toBe(true)
  })

  it('rejects modified, already-handled, composing, and unrelated keys', () => {
    expect(isThreadFindShortcut(keyEvent({ ctrlKey: false }))).toBe(false)
    expect(isThreadFindShortcut(keyEvent({ altKey: true }))).toBe(false)
    expect(isThreadFindShortcut(keyEvent({ shiftKey: true }))).toBe(false)
    expect(isThreadFindShortcut(keyEvent({ defaultPrevented: true }))).toBe(false)
    expect(isThreadFindShortcut(keyEvent({ isComposing: true }))).toBe(false)
    expect(isThreadFindShortcut(keyEvent({ key: 'g' }))).toBe(false)
  })
})

describe('threadFindNavigation', () => {
  it('maps Enter to next and Shift+Enter to previous', () => {
    expect(threadFindNavigation('Enter', false)).toBe('next')
    expect(threadFindNavigation('Enter', true)).toBe('previous')
    expect(threadFindNavigation('Escape', false)).toBeNull()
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
