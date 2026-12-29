import type { ClaraThreadMessagesHistory } from '@clara/api-contract'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@clara/ui/components/alert'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { historyNoticeFor } from '@/features/chat/history-state'
import { ArrowsClockwiseIcon, SpinnerIcon, WarningIcon } from '@phosphor-icons/react'

/** A compact line above a transcript for history that is still importing or incomplete. */
export function HistoryStateNotice({
  history,
  refreshing,
  onRefresh,
  className,
}: {
  history: ClaraThreadMessagesHistory | undefined
  refreshing: boolean
  onRefresh: () => void
  className?: string
}) {
  const notice = historyNoticeFor(history)
  if (!notice) return null

  return (
    <Alert
      data-rain="none"
      data-history-state={notice.kind}
      className={cn(
        'mx-3 mt-2 shrink-0 items-center gap-2 border-border/80 bg-card/80 py-2',
        notice.kind === 'incomplete' && 'border-amber-500/40 bg-amber-500/5',
        className
      )}
    >
      {notice.kind === 'pending' ? (
        <SpinnerIcon className="size-4 animate-spin" aria-hidden="true" />
      ) : (
        <WarningIcon className="size-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      )}
      <AlertTitle className="col-start-2">
        <Text as="span" variant="caption" weight="medium">
          {notice.title}
        </Text>
      </AlertTitle>
      <AlertDescription className="col-start-2 text-muted-foreground">
        <Text as="div" variant="caption">
          {notice.description}
          {notice.gap ? <span className="block">Gap: {notice.gap}</span> : null}
          {notice.error ? (
            <span className="block break-words text-amber-700 dark:text-amber-300">
              {notice.error}
            </span>
          ) : null}
        </Text>
      </AlertDescription>
      <AlertAction className="top-1.5 right-1.5">
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={onRefresh}
          disabled={refreshing}
          title="Refresh saved history"
        >
          {refreshing ? (
            <SpinnerIcon className="size-3 animate-spin" />
          ) : (
            <ArrowsClockwiseIcon className="size-3" />
          )}
          {refreshing ? 'Checking…' : 'Refresh'}
        </Button>
      </AlertAction>
    </Alert>
  )
}

/** A pending or incomplete capture must never look like an ordinary empty conversation. */
export function HistoryConversationFallback({
  history,
  refreshing,
  onRefresh,
}: {
  history: ClaraThreadMessagesHistory | undefined
  refreshing: boolean
  onRefresh: () => void
}) {
  const notice = historyNoticeFor(history)
  if (!notice) return null

  return (
    <div
      className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center"
      data-history-state={notice.kind}
      role="status"
    >
      <div
        className={cn(
          'flex size-12 items-center justify-center rounded-popover border bg-card text-muted-foreground',
          notice.kind === 'incomplete' && 'border-amber-500/40 text-amber-600 dark:text-amber-400'
        )}
      >
        {notice.kind === 'pending' ? (
          <SpinnerIcon className="size-5 animate-spin" aria-hidden="true" />
        ) : (
          <WarningIcon className="size-5" aria-hidden="true" />
        )}
      </div>
      <div data-rain="swipe" className="max-w-sm">
        <Text as="p" weight="medium">
          {notice.title}
        </Text>
        <Text as="p" variant="caption" tone="muted" className="mt-1">
          {notice.description}
        </Text>
        {notice.gap ? (
          <Text as="p" variant="caption" tone="muted" className="mt-2">
            Gap: {notice.gap}
          </Text>
        ) : null}
        {notice.error ? (
          <Text
            as="p"
            variant="caption"
            className="mt-1 break-words text-amber-700 dark:text-amber-300"
          >
            {notice.error}
          </Text>
        ) : null}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onRefresh}
        disabled={refreshing}
        className="max-md:h-11 max-md:px-4"
      >
        {refreshing ? (
          <SpinnerIcon className="size-3.5 animate-spin" />
        ) : (
          <ArrowsClockwiseIcon className="size-3.5" />
        )}
        {refreshing ? 'Checking…' : 'Refresh'}
      </Button>
    </div>
  )
}
