import { Link } from 'react-router'
import type { ClaraThread } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import { Badge } from '@clara/ui/components/badge'
import { Text } from '@clara/ui/components/typography'
import { ThreadStatusIcon } from '@/components/threads/thread-status-icon'
import { threadModeOf } from '@/features/chat/thread-mode'
import { resolveAttentionKind } from '@/features/notifications/attention'
import { resolveThreadStatus } from '@/features/threads/thread-status'
import { isThreadUnread } from '@/features/threads/thread-unread'
import { formatCompactAge, formatFullDateTime } from '@/lib/format'

/**
 * One delegated child run. The Sub-agents dock and the running bar above
 * the thread share it so both carry the same sidebar status mark and open the child.
 */
export function SubagentRow({
  thread,
  spaceID,
  active,
  signals,
}: {
  thread: ClaraThread
  spaceID: string | undefined
  active: boolean
  signals: ThreadMailboxSignals | undefined
}) {
  const attention = resolveAttentionKind(signals, threadModeOf(thread).kind, false)
  const status = resolveThreadStatus({ active, attention })
  const unread = isThreadUnread(thread)
  const title = thread.title || thread.agent || 'Sub-agent'
  const content = (
    <Text as="span" variant="caption" className="min-w-0 flex-1">
      <span className="flex items-center gap-1.5">
        <ThreadStatusIcon status={status} unread={unread} size="sm" />
        <Text
          as="span"
          variant="caption"
          weight="medium"
          className="min-w-0 flex-1 truncate"
          title={title}
        >
          {title}
        </Text>
        <span
          className="shrink-0 text-muted-foreground tabular-nums"
          title={formatFullDateTime(thread.time.updated)}
        >
          {formatCompactAge(thread.time.updated)}
        </span>
      </span>
      {thread.agent && thread.agent !== title && (
        <span className="mt-0.5 flex pl-3.5">
          <Badge variant="outline" size="micro" className="h-4 max-w-full px-1.5">
            <span className="truncate">{thread.agent}</span>
          </Badge>
        </span>
      )}
    </Text>
  )

  if (!spaceID) {
    return <div className="px-1.5 py-1.5">{content}</div>
  }

  return (
    <Link
      to={`/s/${encodeURIComponent(spaceID)}/t/${encodeURIComponent(thread.id)}`}
      className="group flex items-start gap-2.5 rounded-control px-1.5 py-1.5 transition-colors hover:state-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {content}
    </Link>
  )
}
