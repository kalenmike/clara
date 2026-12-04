import type { ClaraSpace } from '@clara/api-contract'
import { findSpace } from '@/features/spaces/use-spaces'

/** The space named by a route, or null when the route is not space-scoped. */
export function resolveRouteSpace(
  spaces: readonly ClaraSpace[],
  routeSpaceID: string | undefined
): ClaraSpace | null {
  if (!routeSpaceID) return null
  return findSpace(spaces, routeSpaceID)
}

/**
 * The space a chat surface should show.
 *
 * A space named by the route is authoritative: when it does not resolve, the
 * surface shows nothing rather than borrowing another space's sessions. Only
 * the root start view has no route space, and it falls back to the remembered
 * space and then the first space on a fresh install.
 */
export function resolveActiveSpace(
  spaces: readonly ClaraSpace[],
  routeSpaceID: string | undefined,
  lastSpaceID: string | null
): ClaraSpace | null {
  if (routeSpaceID) return resolveRouteSpace(spaces, routeSpaceID)
  return findSpace(spaces, lastSpaceID) ?? spaces[0] ?? null
}
