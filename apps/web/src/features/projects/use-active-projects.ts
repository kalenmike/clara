import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import type { ClaraProject } from '@clara/api-contract'
import { pruneActiveProjects, toggleActiveProject } from '@/features/projects/active-projects'
import {
  getActiveProjects,
  setActiveProjects,
  subscribeActiveProjects,
} from '@/features/projects/active-projects-store'

/**
 * The projects kept within reach in the sidebar. The project open in the view
 * is always part of the set; deleted and archived projects are dropped.
 */
export function useActiveProjects(
  projects: readonly ClaraProject[],
  activeProjectID: string | null,
  ready: boolean
) {
  const projectIDs = useSyncExternalStore(
    subscribeActiveProjects,
    getActiveProjects,
    getActiveProjects
  )
  const available = useMemo(() => new Set(projects.map((project) => project.id)), [projects])

  useEffect(() => {
    if (!ready) return
    setActiveProjects(pruneActiveProjects(projectIDs, available, activeProjectID))
  }, [activeProjectID, available, projectIDs, ready])

  const toggle = useCallback(
    (projectID: string) => {
      setActiveProjects(toggleActiveProject(getActiveProjects(), projectID, activeProjectID))
    },
    [activeProjectID]
  )

  return { projectIDs, toggle }
}
