import {
  ACTIVE_SPACES_KEY,
  normalizeActiveSpaceIDs,
  readActiveSpaces,
  saveActiveSpaces,
} from '@/lib/storage'
import { sameSpaceIDs } from '@/features/spaces/active-spaces'

let current: string[] | null = null
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

/** The shared selection, read once from storage and kept in sync across surfaces. */
export function getActiveSpaces(): string[] {
  current ??= readActiveSpaces()
  return current
}

export function setActiveSpaces(next: readonly string[]): void {
  const normalized = normalizeActiveSpaceIDs(next)
  if (sameSpaceIDs(normalized, getActiveSpaces())) return
  current = normalized
  saveActiveSpaces(normalized)
  emit()
}

export function subscribeActiveSpaces(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

if (typeof window !== 'undefined') {
  // Two Clara windows share the same device preference.
  window.addEventListener('storage', (event) => {
    if (event.key !== ACTIVE_SPACES_KEY) return
    current = readActiveSpaces()
    emit()
  })
}
