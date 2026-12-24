import { describe, expect, it } from 'vitest'
import { DEFAULT_VOICE_SETTINGS, parseVoiceSettings } from './voice-settings'

describe('parseVoiceSettings', () => {
  it('is off until the user turns it on', () => {
    expect(DEFAULT_VOICE_SETTINGS.enabled).toBe(false)
    expect(parseVoiceSettings(null)).toEqual(DEFAULT_VOICE_SETTINGS)
    expect(parseVoiceSettings('not json')).toEqual(DEFAULT_VOICE_SETTINGS)
    expect(parseVoiceSettings('{"enabled":"yes"}').enabled).toBe(false)
  })

  it('restores a saved choice and drops a malformed microphone', () => {
    const saved = {
      enabled: true,
      provider: 'browser',
      microphone: { id: 'mic-1', label: 'Desk mic' },
      microphoneChoice: true,
    }
    expect(parseVoiceSettings(JSON.stringify(saved))).toEqual(saved)
    expect(
      parseVoiceSettings(JSON.stringify({ ...saved, microphone: { id: 4 } })).microphone
    ).toBeNull()
  })
})
