import { useMemo, useSyncExternalStore } from 'react'
import type { StartFallback } from '@/features/projects/new-thread-target'
import { readStartFallback, saveStartFallback } from '@/lib/storage'

const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Mark a draft that opened somewhere unexpected; `null` once it is settled. */
export function setStartFallback(threadID: string, fallback: StartFallback | null): void {
  saveStartFallback(threadID, fallback ? JSON.stringify(fallback) : null)
  for (const listener of listeners) listener()
}

function parseFallback(raw: string | null): StartFallback | undefined {
  if (!raw) return undefined
  try {
    const value = JSON.parse(raw) as Partial<StartFallback> | null
    if (value?.kind !== 'project' && value?.kind !== 'device') return undefined
    if (typeof value.wanted !== 'string' || typeof value.using !== 'string') return undefined
    return {
      kind: value.kind,
      wanted: value.wanted,
      using: value.using,
      isDefault: value.isDefault === true,
    }
  } catch {
    return undefined
  }
}

export function useStartFallback(threadID: string): StartFallback | undefined {
  const raw = useSyncExternalStore(subscribe, () => readStartFallback(threadID))
  return useMemo(() => parseFallback(raw), [raw])
}
