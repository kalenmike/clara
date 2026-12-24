import { messageOrigin } from '@clara/shared-types'
import type { TimelineItem } from '@/features/chat/timeline'

/** Who a transcript row reads as coming from. `agent` is a peer, not this thread's replies. */
export type TimelineSender = 'user' | 'assistant' | 'agent' | 'automation' | 'shell' | 'system'

/**
 * The sender type of a transcript row. Neighbors that share one read as a
 * group, so replies from different models or agents still belong together.
 */
export function timelineSender(item: TimelineItem): TimelineSender {
  if (item.type === 'hidden-activity') return 'assistant'
  if (item.type === 'event') return item.event.actor === 'user' ? 'user' : 'system'

  switch (item.message.type) {
    case 'user': {
      const kind = messageOrigin(item.message)?.kind ?? 'user'
      // Harness-written input is a notice, like the harness's own event rows.
      return kind === 'harness' ? 'system' : kind
    }
    case 'assistant':
    case 'shell':
      return item.message.type
    default:
      return 'system'
  }
}
