const CLOSE_WARNING_KEY = 'clara.closeWarning'

export type CloseBehavior = 'ask' | 'end' | 'leave'

let cached: CloseBehavior | null = null
const listeners = new Set<() => void>()

/**
 * Device-local: what closing the desktop app does with running threads.
 * Earlier versions stored `on` (ask) or `off` (leave running).
 */
export function parseCloseWarningPreference(raw: string | null): CloseBehavior {
  if (raw === 'ask' || raw === 'on') return 'ask'
  if (raw === 'end') return 'end'
  return 'leave'
}

export function readCloseWarningPreference(): CloseBehavior {
  if (cached !== null) return cached
  try {
    if (typeof window === 'undefined') return 'leave'
    cached = parseCloseWarningPreference(window.localStorage.getItem(CLOSE_WARNING_KEY))
  } catch {
    cached = 'leave'
  }
  return cached
}

export function saveCloseWarningPreference(behavior: CloseBehavior): void {
  cached = behavior
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(CLOSE_WARNING_KEY, behavior)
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
