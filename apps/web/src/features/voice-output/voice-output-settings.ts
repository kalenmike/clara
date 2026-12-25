import type { VoiceSpeechOutput } from '@clara/api-contract'

const VOICE_OUTPUT_SETTINGS_KEY = 'clara.voiceOutput'

export type VoiceOutputSelection = {
  voice: string
  speed: number
}

export type VoiceOutputSettings = {
  /** Set only after the hub's speech service proved that it works. */
  enabled: boolean
  /** Legacy backend key, kept so saved per-backend selections still apply. */
  backend: string
  alwaysSpeak: boolean
  /** Where speech audio plays: streamed to this client or on the hub computer. */
  output: VoiceSpeechOutput
  /** Saved voice and speed by backend ID. */
  selected: Record<string, VoiceOutputSelection>
}

export const DEFAULT_VOICE_OUTPUT_SETTINGS: VoiceOutputSettings = {
  enabled: false,
  backend: 'blab',
  alwaysSpeak: false,
  output: 'stream',
  selected: {},
}

function defaults(): VoiceOutputSettings {
  return { ...DEFAULT_VOICE_OUTPUT_SETTINGS, selected: {} }
}

function parseOutput(value: unknown): VoiceSpeechOutput {
  return value === 'device' || value === 'stream' ? value : DEFAULT_VOICE_OUTPUT_SETTINGS.output
}

let cached: VoiceOutputSettings | null = null
const listeners = new Set<() => void>()

function parseSelected(value: unknown): Record<string, VoiceOutputSelection> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const selected: Record<string, VoiceOutputSelection> = {}
  for (const [backend, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!backend || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const entry = raw as Record<string, unknown>
    if (typeof entry.voice !== 'string' || !entry.voice) continue
    if (typeof entry.speed !== 'number' || !Number.isFinite(entry.speed) || entry.speed <= 0) {
      continue
    }
    selected[backend] = { voice: entry.voice, speed: entry.speed }
  }
  return selected
}

export function parseVoiceOutputSettings(raw: string | null): VoiceOutputSettings {
  if (!raw) return defaults()
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return defaults()
    const record = value as Record<string, unknown>
    return {
      enabled: record.enabled === true,
      backend:
        typeof record.backend === 'string' && record.backend.trim()
          ? record.backend
          : DEFAULT_VOICE_OUTPUT_SETTINGS.backend,
      alwaysSpeak: record.alwaysSpeak === true,
      output: parseOutput(record.output),
      selected: parseSelected(record.selected),
    }
  } catch {
    return defaults()
  }
}

export function readVoiceOutputSettings(): VoiceOutputSettings {
  if (cached) return cached
  try {
    cached = parseVoiceOutputSettings(window.localStorage.getItem(VOICE_OUTPUT_SETTINGS_KEY))
  } catch {
    cached = defaults()
  }
  return cached
}

/** Device-local: playback and voice choices differ per device, so never synced. */
export function saveVoiceOutputSettings(patch: Partial<VoiceOutputSettings>): void {
  const current = readVoiceOutputSettings()
  cached = {
    ...current,
    ...patch,
    output: patch.output === undefined ? current.output : parseOutput(patch.output),
    selected: patch.selected ? { ...patch.selected } : current.selected,
  }
  try {
    window.localStorage.setItem(VOICE_OUTPUT_SETTINGS_KEY, JSON.stringify(cached))
  } catch {
    // Storage can be unavailable in private browsing; keep the in-memory choice.
  }
  for (const listener of listeners) listener()
}

export function subscribeVoiceOutputSettings(listener: () => void): () => void {
  listeners.add(listener)
  if (typeof window === 'undefined') {
    return () => {
      listeners.delete(listener)
    }
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key !== VOICE_OUTPUT_SETTINGS_KEY) return
    cached = null
    listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}
