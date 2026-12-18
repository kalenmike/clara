export type ThreadFindKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'defaultPrevented' | 'isComposing'
>

/**
 * The thread owns Ctrl+F / Command+F only when no other surface already
 * handled the key. The caller is still responsible for yielding to modals and
 * editors that own their own find UI.
 */
export function isThreadFindShortcut(event: ThreadFindKeyEvent): boolean {
  if (event.defaultPrevented || event.isComposing) return false
  if (event.altKey || event.shiftKey) return false
  if (!event.ctrlKey && !event.metaKey) return false
  return event.key.toLowerCase() === 'f'
}

export type ThreadFindDirection = 'previous' | 'next'

/** Enter moves down the matches; Shift+Enter moves back up. */
export function threadFindNavigation(key: string, shiftKey: boolean): ThreadFindDirection | null {
  if (key !== 'Enter') return null
  return shiftKey ? 'previous' : 'next'
}

/** Move through matches with wrap-around, keeping -1 as the empty state. */
export function cycleMatchIndex(
  currentIndex: number,
  count: number,
  direction: ThreadFindDirection
): number {
  if (count <= 0) return -1
  const step = direction === 'next' ? 1 : -1
  if (currentIndex < 0 || currentIndex >= count) {
    return direction === 'next' ? 0 : count - 1
  }
  return (currentIndex + step + count) % count
}
