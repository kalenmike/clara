import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_WAKE_SETTINGS,
  parseWakeSettings,
  readWakeSettings,
  resetWakeSettingsForTests,
  saveWakeSettings,
  subscribeWakeSettings,
} from './wake-settings'

const storage = new Map<string, string>()

beforeEach(() => {
  storage.clear()
  resetWakeSettingsForTests()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value)
      },
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
})

afterEach(() => {
  resetWakeSettingsForTests()
  vi.unstubAllGlobals()
})

describe('parseWakeSettings', () => {
  it('is off with the Blab service until the user turns it on', () => {
    expect(DEFAULT_WAKE_SETTINGS).toEqual({
      enabled: false,
      backend: 'blab',
      model: '',
      threshold: null,
      autoSend: false,
    })
    expect(parseWakeSettings(null)).toEqual(DEFAULT_WAKE_SETTINGS)
    expect(parseWakeSettings('not json')).toEqual(DEFAULT_WAKE_SETTINGS)
    expect(parseWakeSettings('[]')).toEqual(DEFAULT_WAKE_SETTINGS)
    expect(parseWakeSettings('{"enabled":"yes","threshold":"high"}')).toEqual(DEFAULT_WAKE_SETTINGS)
  })

  it('restores the saved service, model, threshold, and switch', () => {
    const saved = {
      enabled: true,
      backend: 'blab',
      model: 'hey_clara',
      threshold: 0.72,
      autoSend: true,
    }
    expect(parseWakeSettings(JSON.stringify(saved))).toEqual(saved)
  })

  it('normalizes malformed fields instead of trusting them', () => {
    const parsed = parseWakeSettings(
      JSON.stringify({
        enabled: true,
        backend: '  blab  ',
        model: '  hey_jarvis ',
        threshold: 9.5,
      })
    )
    expect(parsed).toEqual({
      enabled: true,
      backend: 'blab',
      model: 'hey_jarvis',
      threshold: 9.5,
      autoSend: false,
    })
    expect(parseWakeSettings('{"backend":"   ","model":4,"threshold":null}')).toEqual({
      enabled: false,
      backend: 'blab',
      model: '',
      threshold: null,
      autoSend: false,
    })
    expect(parseWakeSettings('{"threshold":1e309}').threshold).toBeNull()
  })
})

describe('wake settings storage', () => {
  it('persists device-local settings under clara.wakeWord and notifies subscribers', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeWakeSettings(listener)

    saveWakeSettings({ enabled: true, model: 'hey_clara', threshold: 0.6, autoSend: true })
    expect(readWakeSettings()).toEqual({
      enabled: true,
      backend: 'blab',
      model: 'hey_clara',
      threshold: 0.6,
      autoSend: true,
    })
    expect(JSON.parse(storage.get('clara.wakeWord') ?? '{}')).toEqual({
      enabled: true,
      backend: 'blab',
      model: 'hey_clara',
      threshold: 0.6,
      autoSend: true,
    })
    expect(listener).toHaveBeenCalledOnce()

    unsubscribe()
    // A null threshold is a real saved value, not a missing patch field.
    saveWakeSettings({ threshold: null })
    expect(readWakeSettings().threshold).toBeNull()
    expect(listener).toHaveBeenCalledOnce()
  })

  it('falls back to defaults when storage is unavailable', () => {
    vi.stubGlobal('window', {})
    resetWakeSettingsForTests()
    expect(readWakeSettings()).toEqual(DEFAULT_WAKE_SETTINGS)
    expect(() => saveWakeSettings({ enabled: true })).not.toThrow()
    expect(readWakeSettings().enabled).toBe(true)
  })
})
