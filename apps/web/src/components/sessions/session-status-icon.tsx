import { cn } from '@clara/ui/lib/utils'
import { SESSION_STATUS_LABELS, type SessionStatusKind } from '@/features/sessions/session-status'

/** The sidebar uses a compact mark; composer tabs keep the larger one. */
export type SessionStatusMarkSize = 'sm' | 'md'

/** Box classes stay fixed per size, so a mark never resizes when it changes state. */
const BOX: Record<SessionStatusMarkSize, string> = {
  sm: 'size-2 md:size-1.5',
  md: 'size-3.5 md:size-3',
}

/** A hollow ring keeps the same outer box as a filled dot. */
const RING: Record<SessionStatusMarkSize, string> = {
  sm: 'border md:border-[1.5px]',
  md: 'border-2',
}

/** Hue says why the session is listed, never whether it is unread. */
const TONE: Record<SessionStatusKind, string> = {
  question: 'text-violet-500',
  error: 'text-red-500',
  plan: 'text-blue-500',
  review: 'text-amber-500',
  active: 'text-emerald-500',
  idle: 'text-muted-foreground/50',
}

/** Live or blocking states stay filled and pulse; the rest encode read state. */
const ALWAYS_FILLED: ReadonlySet<SessionStatusKind> = new Set(['question', 'active'])

/**
 * The one session status mark. Sidebar rows and composer tabs both render this
 * component so running, blocked, failed, and finished sessions share one visual
 * language, and the same hue always means the same thing.
 *
 * A filled dot means new or live, a hollow ring means seen or settled. Only the
 * finished attention states (error, plan, review) read `unread`; running, idle,
 * and parked sessions ignore it.
 */
export function SessionStatusIcon({
  status,
  unread = false,
  size = 'md',
}: {
  status: SessionStatusKind
  unread?: boolean
  size?: SessionStatusMarkSize
}) {
  const isAttention = status === 'error' || status === 'plan' || status === 'review'
  const filled = ALWAYS_FILLED.has(status) || (isAttention && unread)
  const live = status === 'question' || status === 'active'
  const label = `${SESSION_STATUS_LABELS[status]}${isAttention && unread ? ', unread' : ''}`

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full',
        BOX[size],
        TONE[status],
        filled ? 'bg-current' : cn(RING[size], 'border-current'),
        live && 'animate-pulse motion-reduce:animate-none'
      )}
    />
  )
}
