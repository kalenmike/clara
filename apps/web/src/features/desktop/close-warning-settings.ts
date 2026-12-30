const CLOSE_WARNING_KEY = 'clara.closeWarning'

let cached: boolean | null = null
const listeners = new Set<() => void>()

/** Device-local: whether closing the desktop app warns about running threads. */
export function parseCloseWarningPreference(raw: string | null): boolean {
  return raw === 'on'
}

export function readCloseWarningPreference(): boolean {
  if (cached !== null) return cached
  try {
    if (typeof window === 'undefined') return false
    cached = parseCloseWarningPreference(window.localStorage.getItem(CLOSE_WARNING_KEY))
  } catch {
    cached = false
  }
  return cached
}

export function saveCloseWarningPreference(enabled: boolean): void {
  cached = enabled
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(CLOSE_WARNING_KEY, enabled ? 'on' : 'off')
    }
  } catch {
    // Storage can be unavailable; keep the in-memory choice.
  }
  for (const listener of listeners) listener()
}

export function subscribeCloseWarningPreference(listener: () => void): () => void {
  listeners.add(listener)

  const onStorage = (event: StorageEvent) => {
    if (event.key !== CLOSE_WARNING_KEY) return
    cached = null
    listener()
  }
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

export function resetCloseWarningForTests(): void {
  cached = null
  listeners.clear()
}
