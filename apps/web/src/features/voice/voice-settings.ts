import type { VoiceMicrophone } from './provider'

const VOICE_SETTINGS_KEY = 'clara.voiceInput'

export type VoiceSettings = {
  /** Set only after the provider proved that it works on this device. */
  enabled: boolean
  provider: string
  /** The chosen microphone; null follows the system default. */
  microphone: VoiceMicrophone | null
  /** The last check found that this browser can use a chosen microphone. */
  microphoneChoice: boolean
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  enabled: false,
  provider: 'browser',
  microphone: null,
  microphoneChoice: false,
}

let cached: VoiceSettings | null = null
const listeners = new Set<() => void>()

function parseMicrophone(value: unknown): VoiceMicrophone | null {
  if (!value || typeof value !== 'object') return null
  const { id, label } = value as Record<string, unknown>
  return typeof id === 'string' && id && typeof label === 'string' ? { id, label } : null
}

export function parseVoiceSettings(raw: string | null): VoiceSettings {
  if (!raw) return DEFAULT_VOICE_SETTINGS
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return DEFAULT_VOICE_SETTINGS
    const record = value as Record<string, unknown>
    return {
      enabled: record.enabled === true,
      provider:
        typeof record.provider === 'string' && record.provider
          ? record.provider
          : DEFAULT_VOICE_SETTINGS.provider,
      microphone: parseMicrophone(record.microphone),
      microphoneChoice: record.microphoneChoice === true,
    }
  } catch {
    return DEFAULT_VOICE_SETTINGS
  }
}

export function readVoiceSettings(): VoiceSettings {
  if (cached) return cached
  try {
    cached = parseVoiceSettings(window.localStorage.getItem(VOICE_SETTINGS_KEY))
  } catch {
    cached = DEFAULT_VOICE_SETTINGS
  }
  return cached
}

/** Device-local: support and microphones differ per device, so never synced. */
export function saveVoiceSettings(patch: Partial<VoiceSettings>): void {
  cached = { ...readVoiceSettings(), ...patch }
  try {
    window.localStorage.setItem(VOICE_SETTINGS_KEY, JSON.stringify(cached))
  } catch {
    // Storage can be unavailable in private browsing; keep the in-memory choice.
  }
  for (const listener of listeners) listener()
}

export function subscribeVoiceSettings(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key !== VOICE_SETTINGS_KEY) return
    cached = null
    listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}
