import { notifySettingChanged } from '@/lib/setting-events'

export const SHORTCUT_HINTS_KEY = 'clara.shortcutHints'

let cached: boolean | null = null
const listeners = new Set<() => void>()

export function parseShortcutHints(raw: string | null): boolean | null {
  if (raw === 'on') return true
  if (raw === 'off') return false
  return null
}

export function readShortcutHints(): boolean {
  if (cached !== null) return cached

  try {
    cached = parseShortcutHints(window.localStorage.getItem(SHORTCUT_HINTS_KEY)) !== false
  } catch {
    cached = true
  }

  return cached
}

export function saveShortcutHints(enabled: boolean): void {
  cached = enabled

  try {
    window.localStorage.setItem(SHORTCUT_HINTS_KEY, enabled ? 'on' : 'off')
  } catch {
    // Storage can be unavailable in private browsing; keep the in-memory choice.
  }

  notifySettingChanged(SHORTCUT_HINTS_KEY)
  for (const listener of listeners) listener()
}

export function subscribeShortcutHints(listener: () => void): () => void {
  listeners.add(listener)

  const onStorage = (event: StorageEvent) => {
    if (event.key !== SHORTCUT_HINTS_KEY) return
    cached = null
    listener()
  }
  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}
