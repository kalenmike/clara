import {
  ACTIVE_SPACE_LIMIT,
  ACTIVE_SPACES_KEY,
  normalizeActiveSpaceIDs,
  readActiveSpaces,
  saveActiveSpaces,
} from '@/lib/storage'
import { addActiveSpace, pruneActiveSpaces, sameSpaceIDs } from '@/features/spaces/active-spaces'
import { notifySettingChanged } from '@/lib/setting-events'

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
  notifySettingChanged(ACTIVE_SPACES_KEY)
}

/**
 * Pin a space the person just opened. Unknown IDs are dropped only when the
 * list is full: another device may have pinned a space not loaded here yet.
 */
export function pinOpenedSpace(spaceID: string, available: ReadonlySet<string>): void {
  const stored = getActiveSpaces()
  if (stored.includes(spaceID) || !available.has(spaceID)) return
  setActiveSpaces(
    stored.length < ACTIVE_SPACE_LIMIT
      ? addActiveSpace(stored, spaceID)
      : pruneActiveSpaces(stored, available, spaceID)
  )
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
