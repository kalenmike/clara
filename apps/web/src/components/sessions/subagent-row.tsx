import type { MouseEvent } from 'react'
import { Link } from 'react-router'
import type { ClaraSession } from '@clara/api-contract'
import type { SessionMailboxSignals } from '@clara/shared-types'
import { SessionStatusIcon } from '@/components/sessions/session-status-icon'
import { resolveAttentionKind } from '@/features/notifications/attention'
import { resolveSessionStatus } from '@/features/sessions/session-status'
import { isSessionUnread } from '@/features/sessions/session-unread'
import { formatRelativeTime } from '@/lib/format'

/**
 * One delegated child run. The Sub-agents dock and the status bar's running
 * list share it so both carry the same sidebar status mark and open the child.
 */
export function SubagentRow({
  session,
  spaceID,
  active,
  signals,
  onNavigate,
}: {
  session: ClaraSession
  spaceID: string | undefined
  active: boolean
  signals: SessionMailboxSignals | undefined
  /** Called for a plain left click before the route change, to dismiss a host. */
  onNavigate?: () => void
}) {
  const attention = resolveAttentionKind(signals, session.agent, false)
  const status = resolveSessionStatus({ active, attention })
  const unread = isSessionUnread(session)
  const title = session.title || session.agent || 'Sub-agent'
  const content = (
    <span className="min-w-0 flex-1">
      <span className="flex items-center gap-1.5">
        <span className="min-w-0 flex-1 truncate text-xs font-medium">{title}</span>
        <SessionStatusIcon status={status} unread={unread} size="sm" />
      </span>
      <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
        <span className="shrink-0">{formatRelativeTime(session.time.updated)}</span>
        {session.agent && <span className="truncate">{session.agent}</span>}
      </span>
    </span>
  )

  if (!spaceID) {
    return <div className="px-2 py-1.5">{content}</div>
  }

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0) return
    if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
    onNavigate?.()
  }

  return (
    <Link
      to={`/s/${encodeURIComponent(spaceID)}/s/${encodeURIComponent(session.id)}`}
      onClick={handleClick}
      className="group flex items-start gap-2.5 rounded-md px-2 py-1.5 transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {content}
    </Link>
  )
}
