import type { TimelineItem } from '@/features/chat/timeline'

export type MessageStepDirection = 'up' | 'down'

/**
 * Find the next or previous transcript row that carries a message. System
 * events and hidden-activity rows are skipped so a step always lands on a real
 * message header instead of a divider or a thinking footer.
 *
 * When the row at the top edge is a message whose header is scrolled out of
 * view, stepping up returns that same row so the caller can align it first.
 * This keeps the newest message's top reachable at the bottom of the thread
 * instead of skipping straight to the previous message.
 */
export function stepMessageIndex(
  items: readonly TimelineItem[],
  currentIndex: number,
  direction: MessageStepDirection,
  currentTopVisible = true
): number | null {
  if (items.length === 0) return null

  if (direction === 'down') {
    for (let index = Math.max(0, currentIndex + 1); index < items.length; index += 1) {
      if (items[index]?.type === 'message') return index
    }
    return null
  }

  const current = items[currentIndex]
  if (!currentTopVisible && current?.type === 'message') return currentIndex

  for (let index = Math.min(currentIndex - 1, items.length - 1); index >= 0; index -= 1) {
    if (items[index]?.type === 'message') return index
  }
  return null
}
