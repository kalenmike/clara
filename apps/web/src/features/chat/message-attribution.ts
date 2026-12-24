import type { ClaraThreadMessage } from '@clara/api-contract'
import type { TimelineItem } from '@/features/chat/timeline'

/** Who a transcript row reads as coming from. */
export type TimelineSender = 'user' | 'assistant' | 'automation' | 'shell' | 'system'

/**
 * A user message can be synthetic input from an automation source. The harness
 * keeps it in the user branch, but Clara must not attribute it to the person.
 */
export function isSyntheticMessage(message: ClaraThreadMessage): boolean {
  return message.type === 'user' && message.metadata?.synthetic === true
}

/**
 * The sender type of a transcript row. Neighbors that share one read as a
 * group, so replies from different models or agents still belong together.
 */
export function timelineSender(item: TimelineItem): TimelineSender {
  if (item.type === 'hidden-activity') return 'assistant'
  if (item.type === 'event') return item.event.actor === 'user' ? 'user' : 'system'

  switch (item.message.type) {
    case 'user':
      return isSyntheticMessage(item.message) ? 'automation' : 'user'
    case 'assistant':
    case 'shell':
      return item.message.type
    default:
      return 'system'
  }
}
