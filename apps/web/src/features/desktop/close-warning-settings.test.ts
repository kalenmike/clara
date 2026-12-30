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
  it('leaves threads running by default and maps earlier on and off values', () => {
    expect(parseCloseWarningPreference(null)).toBe('leave')
    expect(parseCloseWarningPreference('')).toBe('leave')
    expect(parseCloseWarningPreference('true')).toBe('leave')
    expect(parseCloseWarningPreference('ON')).toBe('leave')
    expect(parseCloseWarningPreference('off')).toBe('leave')
    expect(parseCloseWarningPreference('on')).toBe('ask')
    expect(parseCloseWarningPreference('ask')).toBe('ask')
    expect(parseCloseWarningPreference('end')).toBe('end')
    expect(parseCloseWarningPreference('leave')).toBe('leave')
  })

  it('reads the default when unset or storage is unavailable', () => {
    expect(readCloseWarningPreference()).toBe('leave')
    resetCloseWarningForTests()
    installWindow({ throwOnStorage: true })
    expect(readCloseWarningPreference()).toBe('leave')
  })
})

describe('close warning preference storage', () => {
  it('persists locally, updates readers, and notifies subscribers', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeCloseWarningPreference(listener)

    saveCloseWarningPreference('ask')
    expect(storage.get('clara.closeWarning')).toBe('ask')
    expect(readCloseWarningPreference()).toBe('ask')
    expect(listener).toHaveBeenCalledOnce()

    saveCloseWarningPreference('end')
    expect(storage.get('clara.closeWarning')).toBe('end')
    expect(readCloseWarningPreference()).toBe('end')
    expect(listener).toHaveBeenCalledTimes(2)

    saveCloseWarningPreference('leave')
    expect(storage.get('clara.closeWarning')).toBe('leave')
    expect(readCloseWarningPreference()).toBe('leave')
    expect(listener).toHaveBeenCalledTimes(3)

    unsubscribe()
    saveCloseWarningPreference('ask')
    expect(listener).toHaveBeenCalledTimes(3)
  })

  it('ignores unrelated storage events and refreshes on matching keys', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeCloseWarningPreference(listener)
    expect(readCloseWarningPreference()).toBe('leave')

    storage.set('clara.closeWarning', 'on')
    emitStorage('another-key')
    expect(readCloseWarningPreference()).toBe('leave')
    expect(listener).not.toHaveBeenCalled()

    emitStorage('clara.closeWarning')
    expect(readCloseWarningPreference()).toBe('ask')
    expect(listener).toHaveBeenCalledOnce()
    unsubscribe()
  })
})
