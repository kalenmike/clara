import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  parseCloseWarningPreference,
  readCloseWarningPreference,
  resetCloseWarningForTests,
  saveCloseWarningPreference,
  subscribeCloseWarningPreference,
} from './close-warning-settings'

const storage = new Map<string, string>()
let storageHandlers = new Map<string, Set<(event: StorageEvent) => void>>()

function installWindow(options: { throwOnStorage?: boolean } = {}) {
  storageHandlers = new Map()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => {
        if (options.throwOnStorage) throw new Error('storage unavailable')
        return storage.get(key) ?? null
      },
      setItem: (key: string, value: string) => {
        if (options.throwOnStorage) throw new Error('storage unavailable')
        storage.set(key, value)
      },
    },
    addEventListener: (type: string, handler: (event: StorageEvent) => void) => {
      if (type !== 'storage') return
      const handlers = storageHandlers.get(type) ?? new Set()
      handlers.add(handler)
      storageHandlers.set(type, handlers)
    },
    removeEventListener: (type: string, handler: (event: StorageEvent) => void) => {
      storageHandlers.get(type)?.delete(handler)
    },
  })
}

function emitStorage(key: string | null) {
  for (const handler of [...(storageHandlers.get('storage') ?? [])]) {
    handler({ key } as StorageEvent)
  }
}

beforeEach(() => {
  storage.clear()
  resetCloseWarningForTests()
  installWindow()
})

afterEach(() => {
  resetCloseWarningForTests()
  vi.unstubAllGlobals()
})

describe('close warning preference parsing', () => {
  it('is off by default and accepts only on and off values', () => {
    expect(parseCloseWarningPreference(null)).toBe(false)
    expect(parseCloseWarningPreference('')).toBe(false)
    expect(parseCloseWarningPreference('true')).toBe(false)
    expect(parseCloseWarningPreference('ON')).toBe(false)
    expect(parseCloseWarningPreference('off')).toBe(false)
    expect(parseCloseWarningPreference('on')).toBe(true)
  })

  it('reads the default when unset or storage is unavailable', () => {
    expect(readCloseWarningPreference()).toBe(false)
    resetCloseWarningForTests()
    installWindow({ throwOnStorage: true })
    expect(readCloseWarningPreference()).toBe(false)
  })
})

describe('close warning preference storage', () => {
  it('persists locally, updates readers, and notifies subscribers', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeCloseWarningPreference(listener)

    saveCloseWarningPreference(true)
    expect(storage.get('clara.closeWarning')).toBe('on')
    expect(readCloseWarningPreference()).toBe(true)
    expect(listener).toHaveBeenCalledOnce()

    saveCloseWarningPreference(false)
    expect(storage.get('clara.closeWarning')).toBe('off')
    expect(readCloseWarningPreference()).toBe(false)
    expect(listener).toHaveBeenCalledTimes(2)

    unsubscribe()
    saveCloseWarningPreference(true)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('ignores unrelated storage events and refreshes on matching keys', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeCloseWarningPreference(listener)
    expect(readCloseWarningPreference()).toBe(false)

    storage.set('clara.closeWarning', 'on')
    emitStorage('another-key')
    expect(readCloseWarningPreference()).toBe(false)
    expect(listener).not.toHaveBeenCalled()

    emitStorage('clara.closeWarning')
    expect(readCloseWarningPreference()).toBe(true)
    expect(listener).toHaveBeenCalledOnce()
    unsubscribe()
  })
})
