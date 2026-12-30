import { beforeEach, describe, expect, it, vi } from 'vitest'

const storage = new Map<string, string>()
const listeners = new Set<(event: StorageEvent) => void>()

async function load() {
  vi.resetModules()
  return import('@/features/navigation/vim-navigation')
}

beforeEach(() => {
  storage.clear()
  listeners.clear()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
    addEventListener: (type: string, listener: (event: StorageEvent) => void) => {
      if (type === 'storage') listeners.add(listener)
    },
    removeEventListener: (type: string, listener: (event: StorageEvent) => void) => {
      if (type === 'storage') listeners.delete(listener)
    },
  })
})

describe('Vim navigation preference', () => {
  it('is off by default and parses only on/off', async () => {
    const { parseVimNavigation, readVimNavigation } = await load()

    expect(parseVimNavigation('on')).toBe(true)
    expect(parseVimNavigation('off')).toBe(false)
    expect(parseVimNavigation(null)).toBeNull()
    expect(parseVimNavigation('yes')).toBeNull()
    expect(readVimNavigation()).toBe(false)
  })

  it('persists the choice and notifies subscribers', async () => {
    const { VIM_NAVIGATION_KEY, readVimNavigation, saveVimNavigation, subscribeVimNavigation } =
      await load()
    const listener = vi.fn()
    const stop = subscribeVimNavigation(listener)

    saveVimNavigation(true)
    expect(storage.get(VIM_NAVIGATION_KEY)).toBe('on')
    expect(readVimNavigation()).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)

    for (const onStorage of listeners) {
      onStorage({ key: VIM_NAVIGATION_KEY } as StorageEvent)
    }
    expect(listener).toHaveBeenCalledTimes(2)
    stop()
    expect(listeners.size).toBe(0)
  })
})
