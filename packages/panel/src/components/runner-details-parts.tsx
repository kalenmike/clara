import type { ReactNode } from 'react'
import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Heading } from '@clara/ui/components/typography'
import { formatRelative, formatTimestamp } from '../lib/format.ts'
import { epochTime } from '../lib/runners.ts'

export function Section({
  title,
  action,
  children,
}: {
  title: string
  action?: ReactNode
  children?: ReactNode
}) {
  return (
    <section className="rounded-popover border border-border bg-muted/20 p-2.5">
      <div className="mb-1 flex min-h-6 items-center justify-between gap-2">
        <Heading level={3} variant="caption" className="leading-normal">
          {title}
        </Heading>
        {action}
      </div>
      {children}
    </section>
  )
}

export function Updated({ at, now }: { at: number; now: number }) {
  const iso = epochTime(at)
  // The panel clock ticks behind a load that has just finished.
  return <span title={formatTimestamp(iso)}>Updated {formatRelative(iso, Math.max(now, at))}</span>
}

export function RefreshButton({
  label,
  loading,
  disabled = false,
  onClick,
}: {
  label: string
  loading: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={label}
      aria-busy={loading}
      disabled={disabled || loading}
      onClick={onClick}
    >
      <ArrowClockwiseIcon
        className={`size-3 ${loading ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
    </Button>
  )
}
