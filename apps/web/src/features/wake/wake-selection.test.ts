import { describe, expect, it } from 'vitest'
import type { WakeCapabilities } from './provider'
import { resolveWakeSelection } from './wake-selection'
import { DEFAULT_WAKE_SETTINGS } from './wake-settings'

const CAPABILITIES: WakeCapabilities = {
  backend: 'blab',
  reachable: true,
  available: true,
  requiredModel: true,
  voiceInputReady: true,
  models: [
    { id: 'hey_clara', name: 'Hey Clara' },
    { id: 'hey_jarvis', name: 'Hey Jarvis' },
  ],
  default: 'hey_clara',
  threshold: { min: 0.3, max: 0.9, default: 0.6 },
}

describe('resolveWakeSelection', () => {
  it('uses the backend default model and threshold when nothing is saved', () => {
    expect(resolveWakeSelection(DEFAULT_WAKE_SETTINGS, CAPABILITIES)).toEqual({
      model: 'hey_clara',
      threshold: 0.6,
      modelFallback: false,
      thresholdAdjusted: false,
    })
  })

  it('keeps a valid saved model and threshold', () => {
    expect(
      resolveWakeSelection(
        { enabled: true, backend: 'blab', model: 'hey_jarvis', threshold: 0.75, autoSend: false },
        CAPABILITIES
      )
    ).toEqual({
      model: 'hey_jarvis',
      threshold: 0.75,
      modelFallback: false,
      thresholdAdjusted: false,
    })
  })

  it('falls back from a missing model and clamps an out-of-range threshold', () => {
    expect(
      resolveWakeSelection(
        { enabled: true, backend: 'blab', model: 'gone', threshold: 2, autoSend: false },
        CAPABILITIES
      )
    ).toEqual({
      model: 'hey_clara',
      threshold: 0.9,
      modelFallback: true,
      thresholdAdjusted: true,
    })
    expect(
      resolveWakeSelection(
        { enabled: true, backend: 'blab', model: '', threshold: 0.1, autoSend: false },
        CAPABILITIES
      )
    ).toMatchObject({ threshold: 0.3, thresholdAdjusted: true })
  })

  it('uses the first model when the backend default is not offered', () => {
    const capabilities = { ...CAPABILITIES, default: 'missing' }
    expect(resolveWakeSelection(DEFAULT_WAKE_SETTINGS, capabilities).model).toBe('hey_clara')
    const empty = { ...CAPABILITIES, models: [], default: null }
    expect(resolveWakeSelection(DEFAULT_WAKE_SETTINGS, empty).model).toBe('')
  })
})
