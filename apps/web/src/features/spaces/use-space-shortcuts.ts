import { useEffect, useRef } from 'react'
import type { ClaraSpace } from '@clara/api-contract'
import { spaceShortcutIndex } from '@/lib/keyboard'

/** Overlays that own the keyboard while they are open. */
const OVERLAY_SELECTOR = [
  '[data-slot="dialog-content"]',
  '[data-slot="dropdown-menu-content"]',
  '[data-slot="select-content"]',
  '[data-slot="popover-content"]',
  '[data-slot="hover-card-content"]',
].join(', ')

/**
 * Alt+1 through Alt+5 activate the matching Space in the sidebar's saved order.
 * The hook stays silent while an overlay owns the keyboard, but it intentionally
 * works from text fields so the composer keeps the terminal app's behavior.
 */
export function useSpaceShortcuts({
  spaces,
  onActivate,
  enabled = true,
}: {
  spaces: readonly ClaraSpace[]
  onActivate: (spaceID: string) => void
  enabled?: boolean
}) {
  const spacesRef = useRef(spaces)
  spacesRef.current = spaces
  const onActivateRef = useRef(onActivate)
  onActivateRef.current = onActivate

  useEffect(() => {
    if (!enabled) return

    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229) {
        return
      }
      const slot = spaceShortcutIndex(event)
      if (slot === null) return
      if (document.querySelector(OVERLAY_SELECTOR)) return
      const space = spacesRef.current[slot]
      if (!space) return
      event.preventDefault()
      onActivateRef.current(space.id)
    }

    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [enabled])
}
