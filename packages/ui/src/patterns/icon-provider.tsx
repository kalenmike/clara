import type { ReactNode } from 'react'
import { IconContext } from '@phosphor-icons/react'
import type { IconWeight } from '@phosphor-icons/react'

/**
 * Sets the Phosphor defaults for every icon in a surface. The default size
 * matches the old 24px Lucide default and scales with the root font size so
 * icons without a `size-*` class follow the interface size setting;
 * `weight="light"` is the thinner cut the UI is designed around.
 */
export function IconProvider({
  children,
  weight = 'light',
}: {
  children: ReactNode
  weight?: IconWeight
}) {
  return (
    <IconContext.Provider value={{ size: '1.5rem', weight, 'aria-hidden': true }}>
      {children}
    </IconContext.Provider>
  )
}
