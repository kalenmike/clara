import { useEffect, useState } from 'react'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { THREAD_COLUMN } from '@/components/chat/thread-column'

const LABEL_DELAY_MS = 1_000

const ROWS = [
  ['w-2/3'],
  ['w-full', 'w-11/12', 'w-4/5'],
  ['w-1/2'],
  ['w-full', 'w-5/6', 'w-full', 'w-3/5'],
]

/**
 * Stands in for the transcript through connecting, thread, and message loads,
 * so those phases look like one wait and the rows land where they will stay.
 */
export function ThreadSkeleton({
  label,
  revealLabel = false,
}: {
  /** The current step, announced to screen readers. */
  label: string
  /** Also show the label once the wait is long enough to suggest a problem. */
  revealLabel?: boolean
}) {
  const [slow, setSlow] = useState(false)

  useEffect(() => {
    if (!revealLabel) return
    const timer = window.setTimeout(() => setSlow(true), LABEL_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [revealLabel])

  return (
    <div className="relative h-full min-h-0 overflow-hidden">
      <Text
        as="div"
        role="status"
        variant="caption"
        tone="muted"
        className={
          revealLabel && slow
            ? 'absolute top-2 left-1/2 z-10 -translate-x-1/2 rounded-popover border bg-background px-3 py-1'
            : 'sr-only'
        }
      >
        {label}
      </Text>
      <div aria-hidden="true" className={cn(THREAD_COLUMN, 'divide-y')}>
        {ROWS.map((lines, row) => (
          <div key={row} className="px-2 py-3 sm:px-4">
            <div className="space-y-2 border-l-[3px] border-transparent pl-3">
              {lines.map((width, line) => (
                <Skeleton key={line} className={cn('h-4', width)} />
              ))}
              <Skeleton className="mt-3 h-3 w-24" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
