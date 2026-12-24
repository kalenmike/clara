import { Button } from '@clara/ui/components/button'
import { StarStateIcon } from '@/components/chat/message-actions'
import { FindBar } from '@/components/find/find-bar'

export type ThreadFindBarStatus = 'idle' | 'searching' | 'complete' | 'failed'

/**
 * Thread-specific status copy and history-search progress for the shared find
 * bar, which sits just above the composer. The transcript owns partial results while older pages are fetched.
 */
export function ThreadFindBar({
  query,
  onQueryChange,
  matchCount,
  currentIndex,
  status,
  focusRequest,
  onPrevious,
  onNext,
  onClose,
  onRetry,
  starredOnly = false,
  onToggleStarred,
}: {
  query: string
  onQueryChange: (query: string) => void
  matchCount: number
  /** Zero-based active match, or -1 when there is no active match. */
  currentIndex: number
  status: ThreadFindBarStatus
  /** Increment to move focus back to the query and select it. */
  focusRequest: number
  onPrevious: () => void
  onNext: () => void
  onClose: () => void
  onRetry?: () => void
  /** Only starred messages are shown and searched. */
  starredOnly?: boolean
  /** Omitted while the thread has no stars to filter by. */
  onToggleStarred?: () => void
}) {
  const hasQuery = query.length > 0
  const hasMatches = matchCount > 0
  const searching = status === 'searching'
  const failed = status === 'failed'

  let statusText = ''
  if (hasQuery) {
    if (failed) {
      statusText = hasMatches
        ? `${matchCount} found in loaded messages`
        : `Couldn’t search earlier messages`
    } else if (searching) {
      statusText = hasMatches ? `${matchCount} found…` : 'Searching earlier messages…'
    } else if (!hasMatches) {
      statusText = 'No matches'
    } else if (currentIndex < 0) {
      statusText = `${matchCount} ${matchCount === 1 ? 'match' : 'matches'}`
    } else {
      statusText = `${currentIndex + 1} of ${matchCount}`
    }
  } else if (starredOnly && failed) {
    statusText = 'Couldn’t load earlier starred messages'
  } else if (starredOnly && searching) {
    statusText = 'Loading starred messages…'
  }

  return (
    <FindBar
      label="Find in thread"
      query={query}
      onQueryChange={onQueryChange}
      matchCount={matchCount}
      statusText={statusText}
      busy={searching}
      focusRequest={focusRequest}
      onPrevious={onPrevious}
      onNext={onNext}
      onClose={onClose}
      onRetry={failed ? onRetry : undefined}
      placement="bottom"
      controls={
        onToggleStarred ? (
          <Button
            type="button"
            variant={starredOnly ? 'secondary' : 'ghost'}
            size="icon-sm"
            onClick={onToggleStarred}
            // The bar turns Enter into the next match, which would swallow the press.
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.stopPropagation()
            }}
            aria-pressed={starredOnly}
            aria-label="Show starred messages only"
            title={starredOnly ? 'Show all messages' : 'Show starred messages only'}
            className="shrink-0 max-md:size-11"
          >
            <StarStateIcon starred={starredOnly} className="size-3.5 max-md:size-5" />
          </Button>
        ) : undefined
      }
    />
  )
}
