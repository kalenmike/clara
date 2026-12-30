import { describe, expect, it, vi } from 'vitest'
import { registerLeaderCommandSource, runLeaderAction } from '@/features/shortcuts/leader-commands'
import {
  hideLeader,
  readLeaderSnapshot,
  showLeaderLevel,
  subscribeLeaderSnapshot,
} from '@/features/shortcuts/leader-store'

describe('leader command registry', () => {
  it('runs the newest handler for an action and falls back on unregister', () => {
    const first = vi.fn()
    const second = vi.fn()
    const stopFirst = registerLeaderCommandSource({
      run: (action) => {
        if (action !== 'theme') return false
        first()
        return true
      },
    })
    const stopSecond = registerLeaderCommandSource({
      run: (action) => {
        if (action !== 'theme') return false
        second()
        return true
      },
    })

    expect(runLeaderAction('theme')).toBe(true)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
    expect(runLeaderAction('files')).toBe(false)

    stopSecond()
    expect(runLeaderAction('theme')).toBe(true)
    expect(first).toHaveBeenCalledTimes(1)
    stopFirst()
    expect(runLeaderAction('theme')).toBe(false)
  })
})

describe('leader hint store', () => {
  it('publishes the current level and clears only once', () => {
    hideLeader()
    const listener = vi.fn()
    const unsubscribe = subscribeLeaderSnapshot(listener)

    showLeaderLevel({ items: [{ key: 'n', label: 'New thread', action: 'new-thread' }], path: [] })
    expect(readLeaderSnapshot()).toEqual({
      active: true,
      items: [{ key: 'n', label: 'New thread', action: 'new-thread' }],
      path: [],
    })
    expect(listener).toHaveBeenCalledTimes(1)

    hideLeader()
    expect(readLeaderSnapshot()).toEqual({ active: false })
    expect(listener).toHaveBeenCalledTimes(2)

    hideLeader()
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
  })
})
