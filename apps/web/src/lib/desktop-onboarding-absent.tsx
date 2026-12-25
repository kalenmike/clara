import type { ReactNode } from 'react'

/**
 * The web build replaces desktop first-run setup with this stub. A browser
 * cannot reach the hub's machine, so the deployed artifact carries none of it.
 */
export function DesktopOnboarding({
  children,
}: {
  fresh: boolean
  onHold: (hold: boolean) => void
  children: ReactNode
}) {
  return children
}
