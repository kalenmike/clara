import { cn } from '@clara/ui/lib/utils'
import { useClaraConnection, useClaraEvents } from '@clara/sdk-react'

/**
 * Compact live-stream indicator for the app header. A healthy stream is a single
 * emerald dot; a dropped one becomes a Retry button so recovery is one tap away
 * from any surface.
 */
export function ConnectionHealth({ className }: { className?: string }) {
  const { reconnect, reconnecting } = useClaraConnection()
  const { state } = useClaraEvents()

  if (state === 'live') {
    return (
      <span
        role="status"
        title="Connected"
        aria-label="Connected"
        className={cn('flex size-6 shrink-0 items-center justify-center', className)}
      >
        <span aria-hidden="true" className="size-2 rounded-full bg-emerald-500" />
      </span>
    )
  }

  const pending = reconnecting || state === 'connecting'
  const label = pending ? 'Reconnecting' : 'Retry'

  return (
    <button
      type="button"
      onClick={() => void reconnect()}
      disabled={reconnecting}
      title={pending ? 'Reconnecting to the harness' : 'Reconnect to the harness'}
      className={cn(
        'flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors',
        'outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70',
        'md:h-7 md:min-w-0 md:px-1.5',
        pending
          ? 'text-muted-foreground'
          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'size-1.5 rounded-full',
          pending ? 'animate-pulse bg-amber-500' : 'bg-muted-foreground/50'
        )}
      />
      <span className="hidden sm:inline">{label}</span>
      <span className="sr-only sm:hidden">{label}</span>
    </button>
  )
}
