import type { AttentionKind } from '@/features/notifications/attention'
import {
  THREAD_STATUS_LABELS,
  threadStatusMark,
  type ThreadStatusKind,
} from '@clara/ui/lib/thread-status'

export { THREAD_STATUS_LABELS, threadStatusMark, type ThreadStatusKind }

/**
 * Pick the single mark a thread shows. A waiting question beats a running
 * turn, a running turn beats every finished state, and a thread with nothing
 * to report falls back to a quiet dot. Snoozed threads are parked by their
 * section, so they read as quiet too.
 */
export function resolveThreadStatus(input: {
  active: boolean
  attention: AttentionKind | null
}): ThreadStatusKind {
  if (input.attention === 'question') return 'question'
  if (input.active) return 'active'
  if (input.attention) return input.attention
  return 'idle'
}
