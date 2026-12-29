import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'

import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CircleNotchIcon,
  MagnifyingGlassIcon,
  XIcon,
} from '@phosphor-icons/react'
import { findNavigation } from '@/features/find/find-shortcut'

export type FindBarProps = {
  /** Names the surface in the form, input, and accessible labels. */
  label: string
  query: string
  onQueryChange: (query: string) => void
  matchCount: number
  statusText: string
  busy?: boolean
  /** Increment to move focus back to the query and select it. */
  focusRequest: number
  onPrevious: () => void
  onNext: () => void
  onClose: () => void
  onRetry?: () => void
  /** Where the overlay sits on wider screens; phones always use the top strip. */
  placement?: 'top' | 'bottom'
  /** Extra controls between the query and match navigation. */
  controls?: ReactNode
}

/**
 * The transient find surface shared by the transcript and open files. It lives
 * in the content column: a normal strip on phones and a compact overlay on
 * wider screens, so result status never competes with the header or toolbar.
 */
export function FindBar({
  label,
  query,
  onQueryChange,
  matchCount,
  statusText,
  busy = false,
  focusRequest,
  onPrevious,
  onNext,
  onClose,
  onRetry,
  placement = 'top',
  controls,
}: FindBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const hasMatches = matchCount > 0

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
    const direction = findNavigation(event.key, event.shiftKey)
    if (!direction) return
    if (hasMatches) {
      event.preventDefault()
      if (direction === 'previous') onPrevious()
      else onNext()
    }
  }

  return (
    <form
      role="search"
      data-rain="none"
      aria-label={label}
      onSubmit={(event) => event.preventDefault()}
      onKeyDown={handleKeyDown}
      className={cn(
        'relative z-20 flex shrink-0 flex-col gap-1 border-b border-border/60 bg-background/95 px-2 py-2 shadow-sm backdrop-blur',
        'md:absolute md:right-3 md:w-[min(22rem,calc(100%-1.5rem))] md:rounded-popover md:border md:border-border md:p-1.5 md:shadow-md',
        // Status opens above the input at the bottom, so the input never moves.
        placement === 'bottom' ? 'md:bottom-2 md:flex-col-reverse' : 'md:top-2'
      )}
    >
      <div className="flex min-w-0 items-center gap-1">
        <div className="relative min-w-0 flex-1">
          <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground md:left-2.5 md:size-3.5" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={label}
            aria-label={label}
            autoComplete="off"
            spellCheck={false}
            aria-busy={busy}
            className="h-10 pr-2 pl-9 md:h-8 md:pl-8"
          />
        </div>

        {controls}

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
        <Text
          as="div"
          variant="caption"
          tone="muted"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="flex min-w-0 items-center gap-2 px-1"
        >
          {busy && <CircleNotchIcon className="size-3 shrink-0 animate-spin" />}
          <span className="min-w-0 truncate">{statusText}</span>
          {onRetry && (
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={onRetry}
              className="h-auto shrink-0 p-0 font-medium text-foreground underline underline-offset-2 hover:text-primary"
            >
              Retry
            </Button>
          )}
        </Text>
      ) : null}
    </form>
  )
}
