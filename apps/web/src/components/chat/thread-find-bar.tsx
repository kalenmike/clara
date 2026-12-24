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
    />
  )
}
