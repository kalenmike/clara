import { Link } from 'react-router'
import type { ClaraHistoryThread } from '@clara/api-contract'
import { Card, CardContent } from '@clara/ui/components/card'
import { HistoryStatusBadge } from '@/components/history/history-status-badge'
import { historyThreadTitle } from '@/features/history/history-threads'
import { formatRelativeTime } from '@/lib/format'
import { ArchiveBoxIcon } from '@phosphor-icons/react'

export function HistoryThreadCard({
  thread,
  href,
  spaceName,
}: {
  thread: ClaraHistoryThread
  href: string
  spaceName?: string
}) {
  const title = historyThreadTitle(thread)
  const count = thread.messageCount === 1 ? '1 message' : `${thread.messageCount} messages`
  const preview = thread.latestMessage?.preview?.trim()

  return (
    <Link
      to={href}
      state={{ historyThread: thread }}
      className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Card className="transition-colors hover:bg-accent/40">
        <CardContent className="flex items-start gap-3 p-4">
          <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border bg-card text-muted-foreground">
            <ArchiveBoxIcon className="size-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="min-w-0 truncate text-sm font-medium">{title}</span>
              <HistoryStatusBadge status={thread.status} />
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Updated {formatRelativeTime(thread.updatedAt)} · {count}
              {spaceName ? ` · ${spaceName}` : ''}
            </p>
            {preview ? (
              <p className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground">
                {thread.latestMessage?.author ? (
                  <span className="font-medium text-foreground/70">
                    {thread.latestMessage.author}:{' '}
                  </span>
                ) : null}
                {preview}
              </p>
            ) : thread.status === 'pending' ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Waiting for the hub to capture this thread.
              </p>
            ) : null}
            {thread.status === 'incomplete' && (thread.lastError || thread.gap) ? (
              <p className="mt-1 break-words text-[11px] text-amber-700 dark:text-amber-300">
                {thread.lastError ?? `Gap: ${thread.gap}`}
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </Link>
  )
}
