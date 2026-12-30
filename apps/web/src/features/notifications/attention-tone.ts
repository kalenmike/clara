import type { AttentionKind } from '@clara/shared-types'
import { THREAD_STATUS_TONE } from '@clara/ui/lib/thread-status'

export type AttentionTone = {
  /** The mark or icon itself. */
  text: string
  /** Small type that carries the same state, tuned for contrast. */
  label: string
  /** Filled background for a count badge or dot. */
  bg: string
  /** Selected-request ring. */
  ring: string
  /** Request-card border. */
  border: string
}

/**
 * The one palette for attention states. Thread status marks, project badges,
 * and composer question accents all read this map so one state never drifts to
 * a different hue.
 */
export const ATTENTION_TONE: Record<AttentionKind, AttentionTone> = {
  question: {
    text: THREAD_STATUS_TONE.question,
    label: 'text-violet-600 dark:text-violet-400',
    bg: 'bg-violet-500',
    ring: 'ring-violet-500/40',
    border: 'border-violet-500/30',
  },
  error: {
    text: THREAD_STATUS_TONE.error,
    label: 'text-red-600 dark:text-red-400',
    bg: 'bg-red-500',
    ring: 'ring-red-500/40',
    border: 'border-red-500/30',
  },
  plan: {
    text: THREAD_STATUS_TONE.plan,
    label: 'text-blue-600 dark:text-blue-400',
    bg: 'bg-blue-500',
    ring: 'ring-blue-500/40',
    border: 'border-blue-500/30',
  },
  review: {
    text: THREAD_STATUS_TONE.review,
    label: 'text-amber-600 dark:text-amber-400',
    bg: 'bg-amber-500',
    ring: 'ring-amber-500/40',
    border: 'border-amber-500/30',
  },
}
