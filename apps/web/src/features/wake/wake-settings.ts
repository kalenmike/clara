const WAKE_SETTINGS_KEY = 'clara.wakeWord'

export const DEFAULT_WAKE_BACKEND = 'blab'

export type WakeSettings = {
  /** Set only after the wake backend and voice input proved they work here. */
  enabled: boolean
  /** The local wake service; Blab is the first backend. */
  backend: string
  /** The selected model ID, or an empty string to follow the backend default. */
  model: string
  /** A saved detection threshold, or null to follow the backend default. */
  threshold: number | null
  /** Send a fresh wake-started draft once Blab reports silence after speech. */
  autoSend: boolean
}

export const DEFAULT_WAKE_SETTINGS: WakeSettings = {
  enabled: false,
  backend: DEFAULT_WAKE_BACKEND,
  model: '',
  threshold: null,
  autoSend: false,
}

function defaults(): WakeSettings {
  return { ...DEFAULT_WAKE_SETTINGS }
}

let cached: WakeSettings | null = null
const listeners = new Set<() => void>()

export function parseWakeSettings(raw: string | null): WakeSettings {
  if (!raw) return defaults()
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return defaults()
    const record = value as Record<string, unknown>
    const backend =
      typeof record.backend === 'string' && record.backend.trim()
        ? record.backend.trim()
        : DEFAULT_WAKE_BACKEND
    const model = typeof record.model === 'string' ? record.model.trim() : ''
    const threshold =
      typeof record.threshold === 'number' && Number.isFinite(record.threshold)
        ? record.threshold
        : null
    return {
      enabled: record.enabled === true,
      backend,
      model,
      threshold,
      autoSend: record.autoSend === true,
    }
  } catch {
    return defaults()
  }
}

export function readWakeSettings(): WakeSettings {
  if (cached) return cached
  try {
    cached = parseWakeSettings(
      typeof window === 'undefined' ? null : window.localStorage.getItem(WAKE_SETTINGS_KEY)
    )
  } catch {
    cached = defaults()
  }
  return cached
}

/** Device-local: support and microphones differ per device, so never synced. */
export function saveWakeSettings(patch: Partial<WakeSettings>): void {
  const current = readWakeSettings()
  cached = {
    ...current,
    ...patch,
    enabled: patch.enabled ?? current.enabled,
    backend: patch.backend ?? current.backend,
    model: patch.model ?? current.model,
    threshold: patch.threshold === undefined ? current.threshold : patch.threshold,
    autoSend: patch.autoSend ?? current.autoSend,
  }
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(WAKE_SETTINGS_KEY, JSON.stringify(cached))
    }
  } catch {
    // Storage can be unavailable in private browsing; keep the in-memory choice.
  }
  for (const listener of listeners) listener()
}

export function subscribeWakeSettings(listener: () => void): () => void {
  listeners.add(listener)
  if (typeof window === 'undefined') {
    return () => {
      listeners.delete(listener)
    }
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key !== WAKE_SETTINGS_KEY) return
    cached = null
    listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

/** Test seam: forget the in-memory copy after swapping storage. */
export function resetWakeSettingsForTests(): void {
  cached = null
}
