export const MATRIX_RAIN_KEY = 'clara.matrixRain'

let cache: boolean | null = null
const listeners = new Set<() => void>()

/** Device-local: the start view draws the rain until this device turns it off. */
export function readMatrixRain(): boolean {
  if (cache !== null) return cache

  try {
    cache = window.localStorage.getItem(MATRIX_RAIN_KEY) !== 'off'
  } catch {
    cache = true
  }

  return cache
}

export function saveMatrixRain(enabled: boolean): void {
  cache = enabled

  try {
    window.localStorage.setItem(MATRIX_RAIN_KEY, enabled ? 'on' : 'off')
  } catch {
    // Storage can be unavailable in private browsing; keep the in-memory choice.
  }

  for (const listener of listeners) listener()
}

export function subscribeMatrixRain(listener: () => void): () => void {
  listeners.add(listener)

  const onStorage = (event: StorageEvent) => {
    if (event.key !== MATRIX_RAIN_KEY) return
    cache = null
    listener()
  }
  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}
