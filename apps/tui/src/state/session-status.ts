import { ATTENTION_LABELS, type AttentionKind } from '@clara/sdk'
import { COLORS } from '../theme.ts'
import type { SessionStatusKind } from '../types.ts'

/** Same wording as the web client's session status labels. */
export const SESSION_STATUS_LABELS: Record<SessionStatusKind, string> = {
  ...ATTENTION_LABELS,
  active: 'Running',
  idle: 'Idle',
}

const SESSION_STATUS_COLORS: Record<SessionStatusKind, string> = {
  question: COLORS.question,
  error: COLORS.error,
  plan: COLORS.plan,
  review: COLORS.review,
  active: COLORS.running,
  idle: COLORS.idle,
}

export function sessionStatusColor(status: SessionStatusKind): string {
  return SESSION_STATUS_COLORS[status]
}

/**
 * Pick the one state a thread shows, in the same order as the web client:
 * a waiting question, then a running turn, then any finished attention state,
 * then idle.
 */
export function resolveSessionStatus(input: {
  active: boolean
  attention: AttentionKind | null
}): SessionStatusKind {
  if (input.attention === 'question') return 'question'
  if (input.active) return 'active'
  return input.attention ?? 'idle'
}
