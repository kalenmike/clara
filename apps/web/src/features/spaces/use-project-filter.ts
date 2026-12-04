import { useCallback, useState } from 'react'
import type { ProjectFilter } from '@/lib/project-filter'
import { readProjectFilter, saveProjectFilter } from '@/lib/storage'

type FilterState = {
  spaceID: string | null
  filter: ProjectFilter
}

/**
 * Drop project IDs the space no longer has. An empty result becomes `null`,
 * which shows every remaining project instead of hiding them all.
 */
export function pruneProjectFilter(
  filter: ProjectFilter,
  projectIDs: readonly string[]
): ProjectFilter {
  if (filter === null) return null
  const allowed = new Set(projectIDs)
  const next = filter.filter((id) => allowed.has(id))
  if (next.length === 0 || next.length === projectIDs.length) return null
  return next
}

function sameFilter(a: ProjectFilter, b: ProjectFilter): boolean {
  if (a === null || b === null) return a === b
  return a.length === b.length && a.every((id, index) => id === b[index])
}

function loadProjectFilter(spaceID: string | null, projectIDs: readonly string[]): ProjectFilter {
  if (!spaceID) return null
  return pruneProjectFilter(readProjectFilter(spaceID), projectIDs)
}

/**
 * The project filter for one space, persisted per space and pruned as projects
 * come and go. Reconciles during render so switching spaces never shows the
 * previous space's filter for a frame.
 */
export function useProjectFilter(spaceID: string | null, projectIDs: readonly string[]) {
  const [state, setState] = useState<FilterState>(() => ({
    spaceID,
    filter: loadProjectFilter(spaceID, projectIDs),
  }))

  const loaded = state.spaceID === spaceID ? state.filter : loadProjectFilter(spaceID, projectIDs)
  const filter = pruneProjectFilter(loaded, projectIDs)
  if (state.spaceID !== spaceID || !sameFilter(state.filter, filter)) {
    setState({ spaceID, filter })
  }

  const setFilter = useCallback(
    (next: ProjectFilter) => {
      if (spaceID) saveProjectFilter(spaceID, next)
      setState({ spaceID, filter: next })
    },
    [spaceID]
  )

  return { filter, setFilter }
}
