import { Link } from 'react-router'
import type { ClaraSpace } from '@clara/api-contract'
import { ClockCounterClockwiseIcon, RecordIcon } from '@phosphor-icons/react'
import { ThreadStatusIcon } from '@/components/threads/thread-status-icon'
import { useStartThreads } from '@/features/threads/use-start-threads'
import { formatCompactAge } from '@/lib/format'

/** Start-view card with the Space's newest threads and current work count. */
export function RecentThreadsCard({ space }: { space: ClaraSpace }) {
  const { recent, outboxCount, pending, isError } = useStartThreads(space)
  const working = outboxCount > 0

  return (
    <div className="w-full max-w-sm rounded-xl border bg-card p-3 text-left">
      <div className="flex items-center gap-1.5 text-sm font-medium">
        <ClockCounterClockwiseIcon className="size-4 text-muted-foreground" />
        Recent threads
      </div>
      {pending && recent.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">Loading recent threads…</p>
      ) : isError && recent.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">Could not load recent threads.</p>
      ) : recent.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">No recent threads yet.</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {recent.map(({ thread, status, unread, subagentsRunning }) => (
            <li key={thread.id}>
              <Link
                to={`/s/${space.id}/t/${thread.id}`}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <ThreadStatusIcon
                  status={status}
                  unread={unread}
                  size="sm"
                  subagentsRunning={subagentsRunning}
                />
                <span className="min-w-0 flex-1 truncate">{thread.title || 'Untitled thread'}</span>
                <span className="shrink-0 text-[10px] text-muted-foreground">
                  {formatCompactAge(thread.time.updated)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
        {working ? (
          <RecordIcon className="size-3 shrink-0 animate-pulse text-emerald-500" />
        ) : (
          <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/30" />
        )}
        <span>
          {working
            ? `${outboxCount} ${outboxCount === 1 ? 'thread' : 'threads'} in progress`
            : 'No threads in progress.'}
        </span>
      </p>
    </div>
  )
}
