import { describe, expect, it } from 'vitest'
import { DEFAULT_VOICE_OUTPUT_SETTINGS, parseVoiceOutputSettings } from './voice-output-settings'

describe('parseVoiceOutputSettings', () => {
  it('is off with the Blab backend until the user turns it on', () => {
    expect(DEFAULT_VOICE_OUTPUT_SETTINGS).toEqual({
      enabled: false,
      backend: 'blab',
      alwaysSpeak: false,
      selected: {},
    })
    expect(parseVoiceOutputSettings(null)).toEqual(DEFAULT_VOICE_OUTPUT_SETTINGS)
    expect(parseVoiceOutputSettings('not json')).toEqual(DEFAULT_VOICE_OUTPUT_SETTINGS)
    expect(parseVoiceOutputSettings('[]')).toEqual(DEFAULT_VOICE_OUTPUT_SETTINGS)
    expect(parseVoiceOutputSettings('{"enabled":"yes","alwaysSpeak":1}')).toMatchObject({
      enabled: false,
      alwaysSpeak: false,
    })
  })

  it('restores backend, switches, and per-backend voice selections', () => {
    const saved = {
      enabled: true,
      backend: 'blab',
      alwaysSpeak: true,
      selected: {
        blab: { voice: 'voice-1', speed: 1.25 },
        other: { voice: 'voice-2', speed: 0.8 },
      },
    }
    expect(parseVoiceOutputSettings(JSON.stringify(saved))).toEqual(saved)
  })

  it('drops malformed selections and falls back for invalid fields', () => {
    const parsed = parseVoiceOutputSettings(
      JSON.stringify({
        enabled: true,
        backend: '   ',
        alwaysSpeak: false,
        selected: {
          valid: { voice: 'voice-1', speed: 1 },
          emptyVoice: { voice: '', speed: 1 },
          missingSpeed: { voice: 'voice-1' },
          zeroSpeed: { voice: 'voice-1', speed: 0 },
          badSpeed: { voice: 'voice-1', speed: 'fast' },
          array: ['voice-1', 1],
        },
      })
    )

    expect(parsed.backend).toBe('blab')
    expect(parsed.enabled).toBe(true)
    expect(parsed.selected).toEqual({ valid: { voice: 'voice-1', speed: 1 } })
  })
})
