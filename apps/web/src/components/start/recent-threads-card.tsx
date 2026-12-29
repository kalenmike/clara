import { Link } from 'react-router'
import type { ClaraSpace } from '@clara/api-contract'
import { ClockCounterClockwiseIcon, RecordIcon } from '@phosphor-icons/react'
import { ThreadStatusIcon } from '@/components/threads/thread-status-icon'
import { List, ListItem, Text, TextLink } from '@clara/ui/components/typography'
import { useStartThreads } from '@/features/threads/use-start-threads'
import { formatCompactAge } from '@/lib/format'

/** Start-view card with the Space's newest threads and current work count. */
export function RecentThreadsCard({ space }: { space: ClaraSpace }) {
  const { recent, outboxCount, pending, isError } = useStartThreads(space)
  const working = outboxCount > 0

  return (
    <div className="w-full max-w-sm rounded-popover border bg-card p-3 text-left">
      <Text as="div" variant="body" weight="medium" className="flex items-center gap-1.5">
        <ClockCounterClockwiseIcon className="size-4 text-muted-foreground" />
        Recent threads
      </Text>
      {pending && recent.length === 0 ? (
        <Text as="p" variant="caption" tone="muted" className="mt-2">
          Loading recent threads…
        </Text>
      ) : isError && recent.length === 0 ? (
        <Text as="p" variant="caption" tone="muted" className="mt-2">
          Could not load recent threads.
        </Text>
      ) : recent.length === 0 ? (
        <Text as="p" variant="caption" tone="muted" className="mt-2">
          No recent threads yet.
        </Text>
      ) : (
        <List plain className="mt-2 space-y-1">
          {recent.map(({ thread, status, unread, subagentsRunning }) => (
            <ListItem key={thread.id}>
              <Text as="span" variant="caption" className="block">
                <TextLink
                  asChild
                  variant="quiet"
                  className="flex items-center gap-2 rounded-control px-2 py-1.5 text-foreground no-underline hover:no-underline transition-colors hover:state-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <Link to={`/s/${space.id}/t/${thread.id}`}>
                    <ThreadStatusIcon
                      status={status}
                      unread={unread}
                      size="sm"
                      subagentsRunning={subagentsRunning}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {thread.title || 'Untitled thread'}
                    </span>
                    <Text as="span" variant="micro" tone="muted" className="shrink-0">
                      {formatCompactAge(thread.time.updated)}
                    </Text>
                  </Link>
                </TextLink>
              </Text>
            </ListItem>
          ))}
        </List>
      )}
      <Text as="p" variant="caption" tone="muted" className="mt-2 flex items-center gap-1.5">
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
      </Text>
    </div>
  )
}
