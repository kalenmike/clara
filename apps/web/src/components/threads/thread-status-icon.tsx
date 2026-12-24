import { cn } from '@clara/ui/lib/utils'
import { ATTENTION_TONE } from '@/features/notifications/attention-tone'
import {
  THREAD_STATUS_LABELS,
  threadStatusMark,
  type ThreadStatusKind,
} from '@/features/threads/thread-status'

/** The sidebar uses a compact mark; composer tabs keep the larger one. */
export type ThreadStatusMarkSize = 'sm' | 'md'

/** Box classes stay fixed per size, so a mark never resizes when it changes state. */
const BOX: Record<ThreadStatusMarkSize, string> = {
  sm: 'size-2',
  md: 'size-3 md:size-2.5',
}

/**
 * A hollow ring keeps the same outer box as a filled dot. The compact ring stays
 * thin so its centre reads as open beside a dot of the same hue.
 */
const RING: Record<ThreadStatusMarkSize, string> = {
  sm: 'border',
  md: 'border-2 md:border-[1.5px]',
}

/** Hue says why the thread is listed, never whether it is unread. */
const TONE: Record<ThreadStatusKind, string> = {
  question: ATTENTION_TONE.question.text,
  error: ATTENTION_TONE.error.text,
  plan: ATTENTION_TONE.plan.text,
  review: ATTENTION_TONE.review.text,
  active: 'text-emerald-500',
  idle: 'text-muted-foreground/50',
}

/**
 * The one thread status mark. Sidebar rows and composer tabs both render this
 * component so running, blocked, failed, and finished threads share one visual
 * language, and the same hue always means the same thing.
 *
 * A filled dot is unread and a hollow ring is already seen, for every state.
 * Blocked and running threads pulse without changing their fill, and an Inbox
 * row adds the same pulse while its delegated sub-agents still run.
 */
export function ThreadStatusIcon({
  status,
  unread = false,
  size = 'md',
  subagentsRunning = false,
}: {
  status: ThreadStatusKind
  unread?: boolean
  size?: ThreadStatusMarkSize
  subagentsRunning?: boolean
}) {
  const mark = threadStatusMark({ status, unread, subagentsRunning })
  const label = `${THREAD_STATUS_LABELS[status]}${unread ? ', unread' : ''}`

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full',
        BOX[size],
        TONE[status],
        mark.filled ? 'bg-current' : cn(RING[size], 'border-current'),
        mark.live && 'animate-pulse motion-reduce:animate-none'
      )}
    />
  )
}
