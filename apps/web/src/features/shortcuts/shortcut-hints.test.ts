import { beforeEach, describe, expect, it, vi } from 'vitest'

const storage = new Map<string, string>()
const listeners = new Set<(event: StorageEvent) => void>()

async function load() {
  vi.resetModules()
  return import('@/features/shortcuts/shortcut-hints')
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

describe('shortcut hints preference', () => {
  it('is on by default and parses only on/off', async () => {
    const { parseShortcutHints, readShortcutHints } = await load()

    expect(parseShortcutHints('on')).toBe(true)
    expect(parseShortcutHints('off')).toBe(false)
    expect(parseShortcutHints(null)).toBeNull()
    expect(parseShortcutHints('yes')).toBeNull()
    expect(readShortcutHints()).toBe(true)
  })

  it('persists the choice and notifies subscribers and sync', async () => {
    const { SHORTCUT_HINTS_KEY, readShortcutHints, saveShortcutHints, subscribeShortcutHints } =
      await load()
    const listener = vi.fn()
    const stop = subscribeShortcutHints(listener)

    saveShortcutHints(false)
    expect(storage.get(SHORTCUT_HINTS_KEY)).toBe('off')
    expect(readShortcutHints()).toBe(false)
    expect(listener).toHaveBeenCalledTimes(1)

    saveShortcutHints(true)
    expect(storage.get(SHORTCUT_HINTS_KEY)).toBe('on')
    expect(listener).toHaveBeenCalledTimes(2)

    for (const onStorage of listeners) {
      onStorage({ key: SHORTCUT_HINTS_KEY } as StorageEvent)
    }
    expect(listener).toHaveBeenCalledTimes(3)
    stop()
    expect(listeners.size).toBe(0)
  })
})
