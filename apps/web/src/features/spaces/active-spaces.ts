import { ACTIVE_SPACE_LIMIT } from '@/lib/storage'

export function sameSpaceIDs(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

/** Append a space, dropping the oldest one once the selection is full. */
export function addActiveSpace(spaceIDs: readonly string[], spaceID: string): string[] {
  if (spaceIDs.includes(spaceID)) return [...spaceIDs]
  const next = [...spaceIDs, spaceID]
  return next.length > ACTIVE_SPACE_LIMIT ? next.slice(next.length - ACTIVE_SPACE_LIMIT) : next
}

export function removeActiveSpace(spaceIDs: readonly string[], spaceID: string): string[] {
  if (!spaceIDs.includes(spaceID)) return [...spaceIDs]
  return spaceIDs.filter((id) => id !== spaceID)
}

/**
 * Toggle a choice in the space selector. The space currently open in the view
 * always stays selected, and the list never grows past the limit.
 */
export function toggleActiveSpace(
  spaceIDs: readonly string[],
  spaceID: string,
  activeSpaceID: string | null
): string[] {
  if (spaceID === activeSpaceID) return [...spaceIDs]
  if (spaceIDs.includes(spaceID)) return removeActiveSpace(spaceIDs, spaceID)
  if (spaceIDs.length >= ACTIVE_SPACE_LIMIT) return [...spaceIDs]
  return [...spaceIDs, spaceID]
}

/**
 * Drop spaces that no longer exist and keep the open space in the list. The
 * active space is added last so a full list loses its oldest choice.
 */
export function pruneActiveSpaces(
  spaceIDs: readonly string[],
  availableSpaceIDs: ReadonlySet<string>,
  activeSpaceID: string | null
): string[] {
  const kept = spaceIDs.filter((id) => availableSpaceIDs.has(id))
  if (!activeSpaceID || !availableSpaceIDs.has(activeSpaceID) || kept.includes(activeSpaceID)) {
    return kept
  }
  return addActiveSpace(kept, activeSpaceID)
}
