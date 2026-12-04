import type { ClaraProject } from '@clara/api-contract'
import { findProject } from '@/features/projects/use-projects'

/** The project named by a route, or null when the route is not project-scoped. */
export function resolveRouteProject(
  projects: readonly ClaraProject[],
  routeProjectID: string | undefined
): ClaraProject | null {
  if (!routeProjectID) return null
  return findProject(projects, routeProjectID)
}

/**
 * The project a chat surface should show.
 *
 * A project named by the route is authoritative: when it does not resolve, the
 * surface shows nothing rather than borrowing another project's sessions.
 * Only the root start view has no route project, and it falls back to the
 * remembered project and then the first project on a fresh install.
 */
export function resolveActiveProject(
  projects: readonly ClaraProject[],
  routeProjectID: string | undefined,
  lastProjectID: string | null
): ClaraProject | null {
  if (routeProjectID) return resolveRouteProject(projects, routeProjectID)
  return findProject(projects, lastProjectID) ?? projects[0] ?? null
}
