import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import type { ClaraSpace } from '@clara/api-contract'
import { pruneActiveSpaces, toggleActiveSpace } from '@/features/spaces/active-spaces'
import {
  getActiveSpaces,
  setActiveSpaces,
  subscribeActiveSpaces,
} from '@/features/spaces/active-spaces-store'

/**
 * The projects kept within reach in the sidebar. The project open in the view
 * is always part of the set; deleted and archived projects are dropped.
 */
export function useActiveSpaces(
  projects: readonly ClaraSpace[],
  activeProjectID: string | null,
  ready: boolean
) {
  const spaceIDs = useSyncExternalStore(subscribeActiveSpaces, getActiveSpaces, getActiveSpaces)
  const available = useMemo(() => new Set(projects.map((project) => project.id)), [projects])

  useEffect(() => {
    if (!ready) return
    setActiveSpaces(pruneActiveSpaces(spaceIDs, available, activeProjectID))
  }, [activeProjectID, available, spaceIDs, ready])

  const toggle = useCallback(
    (projectID: string) => {
      setActiveSpaces(toggleActiveSpace(getActiveSpaces(), projectID, activeProjectID))
    },
    [activeProjectID]
  )

  return { spaceIDs, toggle }
}
