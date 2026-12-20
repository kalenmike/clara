import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import type { ClaraThread } from '@clara/api-contract'
import { isThreadPathFor, spaceHomeOrChatPath, threadRouteAt } from '@/lib/routes'

export type DeletedThreadRoute = Pick<ClaraThread, 'id' | 'spaceID'>

/**
 * Return the Space start path when the live route still shows one of the
 * deleted threads; otherwise leave the user where they are.
 */
export function deleteNavigationPath(
  pathname: string,
  deleted: readonly DeletedThreadRoute[]
): string | null {
  const route = threadRouteAt(pathname)
  if (!route) return null
  const active = deleted.find((thread) =>
    isThreadPathFor(pathname, thread.spaceID ?? route.spaceID, thread.id)
  )
  return active ? spaceHomeOrChatPath(active.spaceID ?? route.spaceID) : null
}

/**
 * Navigate away only when the thread the user is viewing was deleted. Deletes
 * finish in the background, so the active route is read when the request
 * settles rather than captured when the confirmation closes.
 */
export function useDeleteThreadNavigation(): (deleted: readonly DeletedThreadRoute[]) => void {
  const navigate = useNavigate()
  return useCallback(
    (deleted: readonly DeletedThreadRoute[]) => {
      const target = deleteNavigationPath(window.location.pathname, deleted)
      if (target) navigate(target)
    },
    [navigate]
  )
}
