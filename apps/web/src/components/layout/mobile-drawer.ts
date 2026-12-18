import { isChatPath, isSpaceHomePath } from '@/lib/routes'

/**
 * Selecting a Space from the mobile drawer navigates to its start view, and the
 * drawer stays open so the Space list and its threads remain within reach. Any
 * other route change closes it.
 */
export function shouldCloseDrawerOnPathChange(
  previousPathname: string,
  nextPathname: string
): boolean {
  if (previousPathname === nextPathname) return false
  return !(isChatPath(previousPathname) && isSpaceHomePath(nextPathname))
}
