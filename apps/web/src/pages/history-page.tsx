import { useMemo } from 'react'
import { ArchiveBoxIcon, ArrowsClockwiseIcon, SpinnerIcon } from '@phosphor-icons/react'
import { FullWindowShell } from '@/components/layout/full-window-shell'
import { PageShell } from '@/components/layout/page-shell'
import { HistoryThreadCard } from '@/components/history/history-thread-card'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent } from '@clara/ui/components/card'
import { Skeleton } from '@clara/ui/components/skeleton'
import { historyThreadPath } from '@/features/history/history-threads'
import { useHistoryThreads } from '@/features/history/use-history-threads'
import { resolveActiveSpace } from '@/features/spaces/active-space'
import { spaceLabel } from '@/features/spaces/space-list'
import { useArchivedSpaces, useSpaces } from '@/features/spaces/use-spaces'
import { errorMessage } from '@/lib/errors'
import { readLastSpace } from '@/lib/storage'
import { ConnectedProviders } from '@/providers/connected-providers'

export function HistoryPage() {
  return (
    <FullWindowShell>
      <ConnectedProviders>
        <div className="min-h-0 flex-1">
          <HistoryScreen />
        </div>
      </ConnectedProviders>
    </FullWindowShell>
  )
}

function HistoryScreen() {
  const query = useHistoryThreads()
  const spacesQuery = useSpaces()
  const archivedQuery = useArchivedSpaces()
  const spaces = useMemo(
    () => [...(spacesQuery.data ?? []), ...(archivedQuery.data ?? [])],
    [archivedQuery.data, spacesQuery.data]
  )
  const fallbackSpace = useMemo(
    () => resolveActiveSpace(spaces, undefined, readLastSpace()),
    [spaces]
  )
  const spaceNames = useMemo(
    () => new Map(spaces.map((space) => [space.id, spaceLabel(space)])),
    [spaces]
  )
  const threads = useMemo(() => query.data?.data ?? [], [query.data])
  const pending = query.isLoading && threads.length === 0

  return (
    <PageShell
      title="Retained history"
      eyebrow={
        <>
          <ArchiveBoxIcon className="size-3.5" />
          <span>Hub</span>
        </>
      }
      description="Threads captured in this hub's transcript log. This list reads hub metadata and logs directly, so it stays available when an adapter or live thread list is offline."
      contentClassName="max-w-4xl"
      actions={
        <Button
          variant="outline"
          size="sm"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          {query.isFetching ? (
            <SpinnerIcon className="size-3.5 animate-spin" />
          ) : (
            <ArrowsClockwiseIcon className="size-3.5" />
          )}
          Refresh
        </Button>
      }
    >
      {pending ? (
        <div className="space-y-2" aria-label="Loading saved history">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-20 w-full" />
          ))}
        </div>
      ) : query.isError && threads.length === 0 ? (
        <HistoryError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.isError && (
            <div className="rounded-lg border border-dashed px-4 py-3 text-xs text-muted-foreground">
              Could not refresh saved history. Showing the last result.{' '}
              <button className="underline" onClick={() => void query.refetch()}>
                Retry
              </button>
            </div>
          )}

          {threads.length === 0 ? (
            <HistoryEmpty />
          ) : (
            <div className="space-y-2">
              {threads.map((thread) => {
                const spaceID = thread.spaceID ?? fallbackSpace?.id
                return (
                  <HistoryThreadCard
                    key={thread.threadID}
                    thread={thread}
                    href={historyThreadPath(thread, fallbackSpace?.id)}
                    spaceName={spaceID ? spaceNames.get(spaceID) : undefined}
                  />
                )
              })}
            </div>
          )}

          {query.dataUpdatedAt > 0 && threads.length > 0 && (
            <p className="text-[11px] text-muted-foreground">
              Hub history lists stay separate from live adapter thread lists.
            </p>
          )}
        </>
      )}
    </PageShell>
  )
}

function HistoryEmpty() {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-2 p-8 text-center">
        <ArchiveBoxIcon className="size-8 text-muted-foreground" />
        <p className="text-sm font-medium">No saved history yet</p>
        <p className="max-w-md text-xs text-muted-foreground">
          Turn on <strong>Retained thread history</strong> in the hub panel&apos;s Network view to
          capture thread transcripts here. Saved threads remain readable from this page.
        </p>
      </CardContent>
    </Card>
  )
}

function HistoryError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-2 p-8 text-center">
        <ArchiveBoxIcon className="size-8 text-muted-foreground" />
        <p className="text-sm font-medium">Could not load saved history</p>
        <p className="max-w-sm break-words text-xs text-muted-foreground">{message}</p>
        <Button className="mt-2" size="sm" variant="outline" onClick={onRetry}>
          Retry
        </Button>
      </CardContent>
    </Card>
  )
}
