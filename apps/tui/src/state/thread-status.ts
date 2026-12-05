import { ATTENTION_LABELS, type AttentionKind } from '@clara/sdk'
import { COLORS } from '../theme.ts'
import type { ThreadStatusKind } from '../types.ts'

/** Same wording as the web client's thread status labels. */
export const THREAD_STATUS_LABELS: Record<ThreadStatusKind, string> = {
  ...ATTENTION_LABELS,
  active: 'Running',
  idle: 'Idle',
}

const THREAD_STATUS_COLORS: Record<ThreadStatusKind, string> = {
  question: COLORS.question,
  error: COLORS.error,
  plan: COLORS.plan,
  review: COLORS.review,
  active: COLORS.running,
  idle: COLORS.idle,
}

export function threadStatusColor(status: ThreadStatusKind): string {
  return THREAD_STATUS_COLORS[status]
}

/**
 * Pick the one state a thread shows, in the same order as the web client:
 * a waiting question, then a running turn, then any finished attention state,
 * then idle.
 */
export function resolveThreadStatus(input: {
  active: boolean
  attention: AttentionKind | null
}): ThreadStatusKind {
  if (input.attention === 'question') return 'question'
  if (input.active) return 'active'
  return input.attention ?? 'idle'
}
