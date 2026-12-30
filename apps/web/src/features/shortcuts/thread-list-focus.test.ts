import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  hasPendingThreadListFocus,
  requestThreadListFocus,
  subscribeThreadListFocus,
  takeThreadListFocusRequest,
  threadListFocusOrder,
} from '@/features/shortcuts/thread-list-focus'

const listeners = new Map<string, Set<() => void>>()

beforeEach(() => {
  listeners.clear()
  while (takeThreadListFocusRequest()) {
    // Clear a request left by an earlier test.
  }
  vi.stubGlobal('window', {
    addEventListener: (type: string, listener: () => void) => {
      const set = listeners.get(type) ?? new Set()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener: (type: string, listener: () => void) => {
      listeners.get(type)?.delete(listener)
    },
    dispatchEvent: (event: Event) => {
      for (const listener of listeners.get(event.type) ?? []) listener()
      return true
    },
  })
})

describe('thread list focus', () => {
  it('tries the open thread, then rendered rows, then the rest without repeats', () => {
    expect(
      threadListFocusOrder('current', ['first', 'current'], ['archived', 'first', 'current'])
    ).toEqual(['current', 'first', 'archived'])

    expect(threadListFocusOrder(undefined, [], ['a', 'b'])).toEqual(['a', 'b'])
  })

  it('keeps one pending request until the visible list consumes it', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeThreadListFocus(listener)

    requestThreadListFocus()
    expect(hasPendingThreadListFocus()).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)

    requestThreadListFocus()
    expect(listener).toHaveBeenCalledTimes(2)
    expect(takeThreadListFocusRequest()).toBe(true)
    expect(takeThreadListFocusRequest()).toBe(false)
    expect(hasPendingThreadListFocus()).toBe(false)

    unsubscribe()
    requestThreadListFocus()
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
