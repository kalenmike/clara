import { notifySettingChanged } from '@/lib/setting-events'

export const VIM_NAVIGATION_KEY = 'clara.vimNavigation'

let cached: boolean | null = null
const listeners = new Set<() => void>()

export function parseVimNavigation(raw: string | null): boolean | null {
  if (raw === 'on') return true
  if (raw === 'off') return false
  return null
}

export function readVimNavigation(): boolean {
  if (cached !== null) return cached

  try {
    cached = parseVimNavigation(window.localStorage.getItem(VIM_NAVIGATION_KEY)) === true
  } catch {
    cached = false
  }

  return cached
}

export function saveVimNavigation(enabled: boolean): void {
  cached = enabled

  try {
    window.localStorage.setItem(VIM_NAVIGATION_KEY, enabled ? 'on' : 'off')
  } catch {
    // Storage can be unavailable in private browsing; keep the in-memory choice.
  }

  notifySettingChanged(VIM_NAVIGATION_KEY)
  for (const listener of listeners) listener()
}

export function subscribeVimNavigation(listener: () => void): () => void {
  listeners.add(listener)

  const onStorage = (event: StorageEvent) => {
    if (event.key !== VIM_NAVIGATION_KEY) return
    cached = null
    listener()
  }
  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}
