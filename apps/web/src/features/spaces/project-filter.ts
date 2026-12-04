import type { ClaraProjectLocation, ClaraSession } from '@clara/api-contract'
import { sessionLocation } from '@/features/projects/project-locations'
import type { ProjectFilter } from '@/lib/project-filter'

export type { ProjectFilter } from '@/lib/project-filter'

/**
 * The projects a space shows, or `null` when every project is visible. An empty
 * array is valid storage but the toggle never produces one while projects
 * exist: the last checked project cannot be unchecked.
 */

/** The projects a filter keeps. `null` keeps every project. */
export function visibleProjects<T extends { id: string }>(
  projects: readonly T[],
  filter: ProjectFilter
): T[] {
  if (filter === null) return [...projects]
  const allowed = new Set(filter)
  return projects.filter((project) => allowed.has(project.id))
}

/** Whether a project is checked. `null` checks every project. */
export function isProjectChecked(filter: ProjectFilter, projectID: string): boolean {
  return filter === null || filter.includes(projectID)
}

/**
 * Check or uncheck one project. `null` starts from every project checked.
 *
 * - The checked IDs keep `allProjectIDs` order.
 * - The last checked project cannot be unchecked.
 * - A set covering every project collapses back to `null`.
 * - An empty project list is always `null`.
 */
export function toggleProjectFilter(
  current: ProjectFilter,
  allProjectIDs: readonly string[],
  projectID: string
): ProjectFilter {
  if (allProjectIDs.length === 0) return null

  const checked = new Set(current === null ? allProjectIDs : current)
  if (checked.has(projectID)) checked.delete(projectID)
  else checked.add(projectID)

  // The last checked project cannot be unchecked.
  if (checked.size === 0) return current

  const next = allProjectIDs.filter((id) => checked.has(id))
  if (next.length === allProjectIDs.length) return null
  return next
}

/**
 * Keep the sessions whose project is in the filter. The session's own project
 * wins; otherwise the directory resolves through the known locations. While a
 * filter is active, a session with no resolvable project is hidden.
 */
export function filterSessionsByProject(
  sessions: readonly ClaraSession[],
  filter: ProjectFilter,
  locations: readonly ClaraProjectLocation[]
): ClaraSession[] {
  if (filter === null) return [...sessions]
  const allowed = new Set(filter)
  return sessions.filter((session) => {
    const projectID = session.projectID ?? sessionLocation(session, locations)?.projectID
    return projectID !== undefined && allowed.has(projectID)
  })
}
