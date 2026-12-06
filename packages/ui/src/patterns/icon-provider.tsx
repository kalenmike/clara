import type { ReactNode } from 'react'
import { IconContext } from '@phosphor-icons/react'
import type { IconWeight } from '@phosphor-icons/react'

/**
 * Sets the Phosphor defaults for every icon in a surface. The default size
 * matches the old Lucide default so icons without a `size-*` class keep their
 * footprint; `weight="light"` is the thinner cut the UI is designed around.
 */
export function IconProvider({
  children,
  weight = 'light',
}: {
  children: ReactNode
  weight?: IconWeight
}) {
  return (
    <IconContext.Provider value={{ size: 24, weight, 'aria-hidden': true }}>
      {children}
    </IconContext.Provider>
  )
}
