import { describe, expect, it } from 'vitest'
import { DEFAULT_VOICE_OUTPUT_SETTINGS, parseVoiceOutputSettings } from './voice-output-settings'

describe('parseVoiceOutputSettings', () => {
  it('is off with streamed playback to this client by default', () => {
    expect(DEFAULT_VOICE_OUTPUT_SETTINGS).toEqual({
      enabled: false,
      backend: 'blab',
      alwaysSpeak: false,
      output: 'stream',
      selected: {},
    })
    expect(parseVoiceOutputSettings(null)).toEqual(DEFAULT_VOICE_OUTPUT_SETTINGS)
    expect(parseVoiceOutputSettings('not json')).toEqual(DEFAULT_VOICE_OUTPUT_SETTINGS)
    expect(parseVoiceOutputSettings('[]')).toEqual(DEFAULT_VOICE_OUTPUT_SETTINGS)
    expect(parseVoiceOutputSettings('{"enabled":"yes","alwaysSpeak":1}')).toMatchObject({
      enabled: false,
      alwaysSpeak: false,
      output: 'stream',
    })
  })

  it('restores playback, backend, switches, and per-backend voice selections', () => {
    const saved = {
      enabled: true,
      backend: 'blab',
      alwaysSpeak: true,
      output: 'device',
      selected: {
        blab: { voice: 'voice-1', speed: 1.25 },
        other: { voice: 'voice-2', speed: 0.8 },
      },
    }
    expect(parseVoiceOutputSettings(JSON.stringify(saved))).toEqual(saved)
  })

  it('defaults legacy or invalid playback to this device playback', () => {
    expect(
      parseVoiceOutputSettings(JSON.stringify({ enabled: true, output: 'speaker' }))
    ).toMatchObject({ output: 'stream' })
    expect(
      parseVoiceOutputSettings(JSON.stringify({ enabled: true, output: 'stream' }))
    ).toMatchObject({ output: 'stream' })
  })

  it('drops malformed selections and falls back for invalid fields', () => {
    const parsed = parseVoiceOutputSettings(
      JSON.stringify({
        enabled: true,
        backend: '   ',
        alwaysSpeak: false,
        output: 'device',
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
    expect(parsed.output).toBe('device')
    expect(parsed.selected).toEqual({ valid: { voice: 'voice-1', speed: 1 } })
  })
})
