import { cn } from './utils'

/** Every mark a thread row or composer tab can show. */
export type ThreadStatusKind = 'question' | 'error' | 'plan' | 'review' | 'active' | 'idle'

export const THREAD_STATUS_LABELS: Record<ThreadStatusKind, string> = {
  question: 'Needs Input',
  error: 'Error',
  plan: 'Ready for Review',
  review: 'Thread Complete',
  active: 'Running',
  idle: 'Idle',
}

/**
 * Hue says why the thread is listed, never whether it is unread. The web app's
 * attention palette reads the same text tone for these states.
 */
export const THREAD_STATUS_TONE: Record<ThreadStatusKind, string> = {
  question: 'text-violet-500',
  error: 'text-red-500',
  plan: 'text-blue-500',
  review: 'text-amber-500',
  active: 'text-emerald-500',
  idle: 'text-muted-foreground/50',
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
        THREAD_STATUS_TONE[status],
        mark.filled ? 'bg-current' : cn(RING[size], 'border-current'),
        mark.live && 'animate-pulse motion-reduce:animate-none'
      )}
    />
  )
}
