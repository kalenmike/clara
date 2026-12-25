import { useCallback, useMemo, useSyncExternalStore } from 'react'
import type { ClaraSpace } from '@clara/api-contract'
import {
  moveActiveSpace,
  pruneActiveSpaces,
  toggleActiveSpace,
} from '@/features/spaces/active-spaces'
import {
  getActiveSpaces,
  setActiveSpaces,
  subscribeActiveSpaces,
} from '@/features/spaces/active-spaces-store'

/**
 * The spaces kept within reach in the sidebar. The space open in the view is
 * always part of the set; deleted and archived spaces are left out.
 *
 * This view is derived and only a person's choice writes it back. The stored
 * list syncs between devices, so correcting it here would push this device's
 * open space, or its stale space list, over a choice made elsewhere.
 */
export function useActiveSpaces(
  spaces: readonly ClaraSpace[],
  activeSpaceID: string | null,
  ready: boolean
) {
  const stored = useSyncExternalStore(subscribeActiveSpaces, getActiveSpaces, getActiveSpaces)
  const available = useMemo(() => new Set(spaces.map((space) => space.id)), [spaces])

  const resolve = useCallback(
    (spaceIDs: string[]) =>
      ready ? pruneActiveSpaces(spaceIDs, available, activeSpaceID) : spaceIDs,
    [activeSpaceID, available, ready]
  )
  const spaceIDs = useMemo(() => resolve(stored), [resolve, stored])

  /** Stored spaces this device has not loaded, as one stable value. */
  const unloadedKey = useMemo(
    () => (ready ? stored.filter((id) => !available.has(id)).join(' ') : ''),
    [available, ready, stored]
  )

  const toggle = useCallback(
    (spaceID: string) => {
      setActiveSpaces(toggleActiveSpace(resolve(getActiveSpaces()), spaceID, activeSpaceID))
    },
    [activeSpaceID, resolve]
  )

  const move = useCallback(
    (spaceID: string, targetIndex: number) => {
      setActiveSpaces(moveActiveSpace(resolve(getActiveSpaces()), spaceID, targetIndex))
    },
    [resolve]
  )

  return { spaceIDs, unloadedKey, toggle, move }
}
