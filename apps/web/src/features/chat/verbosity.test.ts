import { beforeEach, describe, expect, it, vi } from 'vitest'

const storage = new Map<string, string>()
const storageListeners = new Set<(event: StorageEvent) => void>()

function fakeLocalStorage() {
  return {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
    removeItem: (key: string) => {
      storage.delete(key)
    },
    clear: () => storage.clear(),
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() {
      return storage.size
    },
  }
}

beforeEach(() => {
  storage.clear()
  storageListeners.clear()
  vi.resetModules()
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: fakeLocalStorage(),
      addEventListener: (type: string, listener: (event: StorageEvent) => void) => {
        if (type === 'storage') storageListeners.add(listener)
      },
      removeEventListener: (type: string, listener: (event: StorageEvent) => void) => {
        if (type === 'storage') storageListeners.delete(listener)
      },
    },
  })
})

function dispatchStorage(key: string) {
  for (const listener of storageListeners) listener({ key } as StorageEvent)
}

describe('verbosity preference', () => {
  it('defaults to Activity and Debug off', async () => {
    const { readVerbosity } = await import('./verbosity')

    expect(readVerbosity()).toEqual({ activity: false, debug: false })
  })

  it('migrates the old shown internal-output toggle to Activity', async () => {
    storage.set('clara.internalMessages', 'shown')

    const { readVerbosity } = await import('./verbosity')

    expect(readVerbosity()).toEqual({ activity: true, debug: false })
  })

  it('normalizes a partial or invalid value', async () => {
    const { DEFAULT_VERBOSITY, normalizeVerbosity } = await import('./verbosity')

    expect(normalizeVerbosity({ activity: true })).toEqual({
      activity: true,
      debug: false,
    })
    expect(normalizeVerbosity({ focus: false, activity: true, debug: false })).toEqual({
      activity: true,
      debug: false,
    })
    expect(normalizeVerbosity(null)).toEqual(DEFAULT_VERBOSITY)
    expect(normalizeVerbosity({ debug: 'yes' })).toEqual(DEFAULT_VERBOSITY)
  })

  it('saves, reads, and toggles one level', async () => {
    const { readVerbosity, saveVerbosity, setVerbosityLevel, VERBOSITY_KEY } =
      await import('./verbosity')

    saveVerbosity({ activity: true, debug: true })
    expect(JSON.parse(storage.get(VERBOSITY_KEY) as string)).toEqual({
      activity: true,
      debug: true,
    })
    expect(readVerbosity()).toEqual({ activity: true, debug: true })

    expect(setVerbosityLevel('activity', false)).toEqual({
      activity: false,
      debug: true,
    })
    expect(readVerbosity()).toEqual({ activity: false, debug: true })
  })

  it('notifies local listeners and reloads after a storage event', async () => {
    const { readVerbosity, saveVerbosity, subscribeVerbosity } = await import('./verbosity')
    const listener = vi.fn()
    const unsubscribe = subscribeVerbosity(listener)

    saveVerbosity({ activity: false, debug: true })
    expect(listener).toHaveBeenCalledTimes(1)

    // An older client may still store the removed Focus level.
    storage.set('clara.verbosity', JSON.stringify({ focus: false, activity: true, debug: true }))
    dispatchStorage('clara.verbosity')

    expect(readVerbosity()).toEqual({ activity: true, debug: true })
    expect(listener).toHaveBeenCalledTimes(2)

    unsubscribe()
    saveVerbosity({ activity: false, debug: false })
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
