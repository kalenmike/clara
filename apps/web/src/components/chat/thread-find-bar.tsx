import { useEffect, useRef, type KeyboardEvent } from 'react'

import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { cn } from '@clara/ui/lib/utils'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CircleNotchIcon,
  MagnifyingGlassIcon,
  XIcon,
} from '@phosphor-icons/react'
import { threadFindNavigation } from '@/features/chat/thread-find-shortcut'

export type ThreadFindBarStatus = 'idle' | 'searching' | 'complete' | 'failed'

/**
 * The transient find surface. It lives in the transcript column: a normal strip
 * on phones and a compact overlay on wider screens, so result status never
 * competes with the thread header or the agent status bar.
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
  const inputRef = useRef<HTMLInputElement>(null)
  const hasQuery = query.length > 0
  const hasMatches = matchCount > 0
  const searching = status === 'searching'
  const failed = status === 'failed'

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [focusRequest])

  const handleKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    const direction = threadFindNavigation(event.key, event.shiftKey)
    if (!direction) return
    if (hasMatches) {
      event.preventDefault()
      if (direction === 'previous') onPrevious()
      else onNext()
    }
  }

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
    <form
      role="search"
      aria-label="Find in thread"
      onSubmit={(event) => event.preventDefault()}
      onKeyDown={handleKeyDown}
      className={cn(
        'relative z-20 flex shrink-0 flex-col gap-1 border-b border-border/60 bg-background/95 px-2 py-2 shadow-sm backdrop-blur',
        'md:absolute md:top-2 md:right-3 md:w-[min(22rem,calc(100%-1.5rem))] md:rounded-lg md:border md:border-border md:p-1.5 md:shadow-md'
      )}
    >
      <div className="flex min-w-0 items-center gap-1">
        <div className="relative min-w-0 flex-1">
          <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground md:left-2.5 md:size-3.5" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Find in thread"
            aria-label="Find in thread"
            autoComplete="off"
            spellCheck={false}
            aria-busy={searching}
            className="h-10 pl-9 pr-2 text-base md:h-8 md:pl-8 md:text-xs"
          />
        </div>

        <div role="group" aria-label="Match navigation" className="flex shrink-0 items-center">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onPrevious}
            disabled={!hasMatches}
            title="Previous match (Shift+Enter)"
            className="max-md:size-11"
          >
            <ArrowUpIcon className="size-3.5 max-md:size-5" />
            <span className="sr-only">Previous match</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onNext}
            disabled={!hasMatches}
            title="Next match (Enter)"
            className="max-md:size-11"
          >
            <ArrowDownIcon className="size-3.5 max-md:size-5" />
            <span className="sr-only">Next match</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            title="Close find (Escape)"
            className="max-md:size-11"
          >
            <XIcon className="size-3.5 max-md:size-5" />
            <span className="sr-only">Close find</span>
          </Button>
        </div>
      </div>

      {statusText ? (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="flex min-w-0 items-center gap-2 px-1 text-[11px] text-muted-foreground"
        >
          {searching && <CircleNotchIcon className="size-3 shrink-0 animate-spin" />}
          <span className="min-w-0 truncate">{statusText}</span>
          {failed && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="shrink-0 font-medium text-foreground underline underline-offset-2 hover:text-primary"
            >
              Retry
            </button>
          )}
        </div>
      ) : null}
    </form>
  )
}
