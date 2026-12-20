export type FindKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'defaultPrevented' | 'isComposing'
>

/** Overlays and owners that handle Ctrl+F/Cmd+F themselves. */
export const FIND_YIELD_SELECTOR = [
  '[data-find-owner]',
  '[role="dialog"]',
  '[data-slot="dialog-content"]',
  '[data-slot="alert-dialog-content"]',
  '[data-slot="sheet-content"]',
  '[data-slot="dropdown-menu-content"]',
  '[data-slot="select-content"]',
  '[data-slot="popover-content"]',
  '[data-slot="hover-card-content"]',
].join(', ')

/**
 * Find owns Ctrl+F / Command+F only when no other surface already handled the
 * key. The caller is still responsible for yielding to modals and editors that
 * own their own find UI.
 */
export function isFindShortcut(event: FindKeyEvent): boolean {
  if (event.defaultPrevented || event.isComposing) return false
  if (event.altKey || event.shiftKey) return false
  if (!event.ctrlKey && !event.metaKey) return false
  return event.key.toLowerCase() === 'f'
}

export type FindDirection = 'previous' | 'next'

/** Enter moves down the matches; Shift+Enter moves back up. */
export function findNavigation(key: string, shiftKey: boolean): FindDirection | null {
  if (key !== 'Enter') return null
  return shiftKey ? 'previous' : 'next'
}

/** Move through matches with wrap-around, keeping -1 as the empty state. */
export function cycleMatchIndex(
  currentIndex: number,
  count: number,
  direction: FindDirection
): number {
  if (count <= 0) return -1
  const step = direction === 'next' ? 1 : -1
  if (currentIndex < 0 || currentIndex >= count) {
    return direction === 'next' ? 0 : count - 1
  }
  return (currentIndex + step + count) % count
}
