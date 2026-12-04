import type { ClaraSpace } from '@clara/api-contract'
import { findSpace } from '@/features/spaces/use-spaces'

/** The project named by a route, or null when the route is not project-scoped. */
export function resolveRouteSpace(
  projects: readonly ClaraSpace[],
  routeProjectID: string | undefined
): ClaraSpace | null {
  if (!routeProjectID) return null
  return findSpace(projects, routeProjectID)
}

/**
 * The project a chat surface should show.
 *
 * A project named by the route is authoritative: when it does not resolve, the
 * surface shows nothing rather than borrowing another project's sessions.
 * Only the root start view has no route project, and it falls back to the
 * remembered project and then the first project on a fresh install.
 */
export function resolveActiveSpace(
  projects: readonly ClaraSpace[],
  routeProjectID: string | undefined,
  lastProjectID: string | null
): ClaraSpace | null {
  if (routeProjectID) return resolveRouteSpace(projects, routeProjectID)
  return findSpace(projects, lastProjectID) ?? projects[0] ?? null
}
