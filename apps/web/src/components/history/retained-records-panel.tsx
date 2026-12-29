import { useMemo } from 'react'
import type { ClaraThreadMessage, ClaraThreadMessagesHistory } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@clara/ui/components/sheet'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { useClaraConnection } from '@clara/sdk-react'
import { HistoryStateNotice } from '@/components/chat/history-state-notice'
import { historyNoticeFor, useThreadHistoryRefresh } from '@/features/chat/history-state'
import {
  retainedRecordBody,
  retainedRecordCounts,
  retainedRecordRole,
} from '@/features/history/retained-records'
import { useRetainedRecords } from '@/features/history/use-retained-records'
import { errorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'
import { ArrowsClockwiseIcon, SpinnerIcon, WarningIcon } from '@phosphor-icons/react'

/** Read-only log viewer for every retained record, including superseded ones. */
export function RetainedRecordsPanel({
  threadID,
  open,
  onOpenChange,
}: {
  threadID: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { client } = useClaraConnection()
  const query = useRetainedRecords(threadID, open)
  const historyRefresh = useThreadHistoryRefresh(client, threadID, () => query.refetch())
  const refreshing = historyRefresh.refreshing || (query.isFetching && !query.isFetchingNextPage)
  const records = useMemo(
    () => query.data?.pages.flatMap((page) => page.messages) ?? [],
    [query.data]
  )
  const pages = query.data?.pages ?? []
  const history =
    pages.length > 0 ? (pages[pages.length - 1]?.history ?? pages[0]?.history) : undefined

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="gap-0 p-0 data-[side=right]:w-full sm:max-w-xl">
        <SheetHeader className="border-b pr-12">
          <div className="flex flex-wrap items-center gap-2">
            <SheetTitle>Retained records</SheetTitle>
            <Badge variant="outline" size="micro">
              Read-only
            </Badge>
          </div>
          <SheetDescription>
            Every record the hub keeps for this thread, including superseded messages. This view
            never changes the live conversation.
          </SheetDescription>
        </SheetHeader>
        <RetainedRecordsList
          records={records}
          history={history}
          loading={query.isPending}
          error={query.isError ? errorMessage(query.error) : undefined}
          refreshing={refreshing}
          hasMore={Boolean(query.hasNextPage)}
          loadingMore={query.isFetchingNextPage}
          onRefresh={historyRefresh.refresh}
          onLoadMore={() => void query.fetchNextPage()}
        />
      </SheetContent>
    </Sheet>
  )
}

/** Presentational body shared by the panel and focused component tests. */
export function RetainedRecordsList({
  records,
  history,
  loading,
  error,
  refreshing,
  hasMore = false,
  loadingMore = false,
  onRefresh,
  onLoadMore,
}: {
  records: readonly ClaraThreadMessage[]
  history?: ClaraThreadMessagesHistory
  loading: boolean
  error?: string
  refreshing: boolean
  hasMore?: boolean
  loadingMore?: boolean
  onRefresh: () => void
  onLoadMore?: () => void
}) {
  const counts = retainedRecordCounts(records)
  const notice = historyNoticeFor(history)
  const recordLabel = counts.total === 1 ? 'record' : 'records'

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Text
        as="div"
        variant="caption"
        tone="muted"
        className="flex flex-wrap items-center gap-2 border-b px-4 py-3"
      >
        <Badge variant="outline" size="micro">
          Read-only
        </Badge>
        <span>
          {counts.total} {recordLabel}
        </span>
        <span aria-hidden="true">·</span>
        <span>{counts.superseded} superseded</span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="ml-auto"
          onClick={onRefresh}
          disabled={refreshing}
          title="Refresh retained records"
        >
          {refreshing ? (
            <SpinnerIcon className="size-3 animate-spin" />
          ) : (
            <ArrowsClockwiseIcon className="size-3" />
          )}
          Refresh
        </Button>
      </Text>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {notice && records.length > 0 ? (
          <HistoryStateNotice
            history={history}
            refreshing={refreshing}
            onRefresh={onRefresh}
            className="mx-0 mt-0 mb-3"
          />
        ) : null}

        {loading && records.length === 0 ? (
          <div className="space-y-3" aria-label="Loading retained records">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-20 w-full" />
            ))}
          </div>
        ) : error && records.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-popover border border-dashed p-8 text-center">
            <WarningIcon className="size-7 text-muted-foreground" />
            <Text as="p" weight="medium">
              Could not load retained records
            </Text>
            <Text as="p" variant="caption" tone="muted" className="max-w-sm break-words">
              {error}
            </Text>
            <Button type="button" size="sm" variant="outline" onClick={onRefresh}>
              Retry
            </Button>
          </div>
        ) : records.length === 0 ? (
          notice ? (
            <div
              className="flex flex-col items-center gap-2 rounded-popover border border-dashed p-8 text-center"
              data-history-state={notice.kind}
            >
              {notice.kind === 'pending' ? (
                <SpinnerIcon className="size-6 animate-spin text-muted-foreground" />
              ) : (
                <WarningIcon className="size-6 text-amber-600 dark:text-amber-400" />
              )}
              <Text as="p" weight="medium">
                {notice.title}
              </Text>
              <Text as="p" variant="caption" tone="muted" className="max-w-sm">
                {notice.description}
              </Text>
              {notice.gap ? (
                <Text as="p" variant="caption" tone="muted">
                  Gap: {notice.gap}
                </Text>
              ) : null}
              {notice.error ? (
                <Text
                  as="p"
                  variant="caption"
                  className="max-w-sm break-words text-amber-700 dark:text-amber-300"
                >
                  {notice.error}
                </Text>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 rounded-popover border border-dashed p-8 text-center">
              <Text as="p" weight="medium">
                No retained records yet
              </Text>
              <Text as="p" variant="caption" tone="muted" className="max-w-sm">
                The hub has not saved any records for this thread.
              </Text>
            </div>
          )
        ) : (
          <div className="space-y-3">
            {records.map((message, index) => (
              <RetainedRecordRow key={`${index}:${message.id}`} message={message} />
            ))}
            {hasMore && onLoadMore ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                onClick={onLoadMore}
                disabled={loadingMore}
              >
                {loadingMore ? (
                  <>
                    <SpinnerIcon className="size-3.5 animate-spin" />
                    Loading…
                  </>
                ) : (
                  'Load more records'
                )}
              </Button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
}

function RetainedRecordRow({ message }: { message: ClaraThreadMessage }) {
  const superseded = message.superseded === true
  const body = retainedRecordBody(message)

  return (
    <article
      className={cn(
        'rounded-popover border p-3',
        superseded && 'border-amber-500/40 bg-amber-500/5'
      )}
      data-superseded={superseded ? 'true' : undefined}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Text as="span" variant="caption" weight="medium">
          {retainedRecordRole(message)}
        </Text>
        <Badge
          variant={superseded ? 'outline' : 'secondary'}
          size="micro"
          className={cn(superseded && 'border-amber-500/50 text-amber-700 dark:text-amber-300')}
        >
          {superseded ? 'Superseded' : 'Current'}
        </Badge>
        <time className="ml-auto" dateTime={new Date(message.time.created).toISOString()}>
          <Text as="span" variant="micro" tone="muted">
            {formatDateTime(message.time.created)}
          </Text>
        </time>
      </div>
      <Text as="p" className="mt-2 whitespace-pre-wrap break-words">
        {body || 'No displayable content.'}
      </Text>
      {superseded ? (
        <Text as="p" variant="micro" tone="muted" className="mt-1">
          Kept in the hub log; not part of the current transcript.
        </Text>
      ) : null}
    </article>
  )
}
