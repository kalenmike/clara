import { ATTENTION_LABELS, type AttentionKind } from '@/features/notifications/attention'

/** Every mark a thread row or composer tab can show. */
export type ThreadStatusKind = 'question' | 'error' | 'plan' | 'review' | 'active' | 'idle'

export const THREAD_STATUS_LABELS: Record<ThreadStatusKind, string> = {
  question: ATTENTION_LABELS.question,
  error: ATTENTION_LABELS.error,
  plan: ATTENTION_LABELS.plan,
  review: ATTENTION_LABELS.review,
  active: 'Running',
  idle: 'Idle',
}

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

type ThreadStatusMark = {
  /** Unread marks are filled; seen marks are a hollow ring. */
  filled: boolean
  /** Blocked, running, and sub-agent-backed threads pulse. */
  live: boolean
}

/**
 * Resolve the visual form of a mark. Unread is the only thing that fills it,
 * for every state, so a filled dot always means the newest turn is unseen.
 */
export function threadStatusMark(input: {
  status: ThreadStatusKind
  unread?: boolean
  /** Delegated children keep the parent's Inbox hue but add the live pulse. */
  subagentsRunning?: boolean
}): ThreadStatusMark {
  return {
    filled: input.unread === true,
    live:
      input.status === 'question' || input.status === 'active' || input.subagentsRunning === true,
  }
}
