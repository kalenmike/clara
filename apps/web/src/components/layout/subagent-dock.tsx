import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Bot, ChevronRight, Loader2 } from 'lucide-react'
import type { ClaraSession } from '@clara/api-contract'
import type { SessionMailboxSignals } from '@clara/shared-types'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { cn } from '@clara/ui/lib/utils'
import { SessionStatusIcon } from '@/components/sessions/session-status-icon'
import { useAgents } from '@/features/catalog/use-catalog'
import { resolveAttentionKind } from '@/features/notifications/attention'
import { subagentSessions } from '@/features/sessions/session-subagents'
import { resolveSessionStatus } from '@/features/sessions/session-status'
import { isSessionUnread } from '@/features/sessions/session-unread'
import { useActiveSessions } from '@/features/sessions/use-sessions'
import { useSessionMailboxSignals } from '@/features/sessions/use-session-mailbox'
import { useSubagentSessions } from '@/features/sessions/use-subagent-sessions'
import { formatRelativeTime } from '@/lib/format'

/**
 * The open thread's delegated runs. A dock rather than a tab: it stays visible
 * over Info, Files, and Terminal, and every row opens its child session.
 */
export function SubagentDock({
  session,
  projectID,
}: {
  session: ClaraSession | undefined
  projectID: string | undefined
}) {
  const [open, setOpen] = useState(true)
  const childrenQuery = useSubagentSessions(session?.id)
  const agentsQuery = useAgents(session?.harnessID)
  const activeQuery = useActiveSessions()

  const children = useMemo(() => childrenQuery.data?.data ?? [], [childrenQuery.data])
  const childrenPending = childrenQuery.isPending
  const agentsPending = children.length > 0 && agentsQuery.isPending
  const pending = childrenPending || agentsPending
  const failed = childrenQuery.isError || (children.length > 0 && agentsQuery.isError)

  const subagents = useMemo(
    () => subagentSessions(children, agentsQuery.data),
    [agentsQuery.data, children]
  )
  const ordered = useMemo(
    () => [...subagents].sort((a, b) => b.time.updated - a.time.updated),
    [subagents]
  )
  const { signals } = useSessionMailboxSignals(ordered)
  const targetProject = projectID ?? session?.projectID

  return (
    <section aria-label="Sub-agents" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors hover:bg-sidebar-accent/60">
          <ChevronRight
            className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
          />
          <Bot className="size-3.5 shrink-0 text-muted-foreground" />
          <span>Sub-agents</span>
          <span className="ml-auto font-mono text-[10px] tabular-nums text-muted-foreground">
            {pending ? '—' : ordered.length}
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="max-h-56 overflow-y-auto px-2 pb-2 [scrollbar-gutter:stable] [scrollbar-width:thin]">
            {pending ? (
              <div className="flex items-center gap-2 px-2 py-2 text-[11px] text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                Loading sub-agents…
              </div>
            ) : failed ? (
              <div className="px-2 py-2 text-[11px] text-muted-foreground">
                Could not load sub-agents.{' '}
                <button
                  type="button"
                  className="underline"
                  onClick={() => {
                    void childrenQuery.refetch()
                    void agentsQuery.refetch()
                  }}
                >
                  Retry
                </button>
              </div>
            ) : ordered.length === 0 ? (
              <div className="px-2 py-2 text-[11px] text-muted-foreground">
                No sub-agents for this thread.
              </div>
            ) : (
              ordered.map((child) => (
                <SubagentRow
                  key={child.id}
                  session={child}
                  projectID={targetProject}
                  active={Boolean(activeQuery.data?.[child.id])}
                  signals={signals.get(child.id)}
                />
              ))
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

function SubagentRow({
  session,
  projectID,
  active,
  signals,
}: {
  session: ClaraSession
  projectID: string | undefined
  active: boolean
  signals: SessionMailboxSignals | undefined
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

  if (!projectID) {
    return <div className="px-2 py-1.5">{content}</div>
  }

  return (
    <Link
      to={`/p/${encodeURIComponent(projectID)}/s/${encodeURIComponent(session.id)}`}
      className="group flex items-start gap-2.5 rounded-md px-2 py-1.5 transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {content}
    </Link>
  )
}
