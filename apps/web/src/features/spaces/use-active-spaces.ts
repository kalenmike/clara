import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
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
 * always part of the set; deleted and archived spaces are dropped.
 */
export function useActiveSpaces(
  spaces: readonly ClaraSpace[],
  activeSpaceID: string | null,
  ready: boolean
) {
  const spaceIDs = useSyncExternalStore(subscribeActiveSpaces, getActiveSpaces, getActiveSpaces)
  const available = useMemo(() => new Set(spaces.map((space) => space.id)), [spaces])

  useEffect(() => {
    if (!ready) return
    setActiveSpaces(pruneActiveSpaces(spaceIDs, available, activeSpaceID))
  }, [activeSpaceID, available, spaceIDs, ready])

  const toggle = useCallback(
    (spaceID: string) => {
      setActiveSpaces(toggleActiveSpace(getActiveSpaces(), spaceID, activeSpaceID))
    },
    [activeSpaceID]
  )

  const move = useCallback((spaceID: string, targetIndex: number) => {
    setActiveSpaces(moveActiveSpace(getActiveSpaces(), spaceID, targetIndex))
  }, [])

  return { spaceIDs, toggle, move }
}
