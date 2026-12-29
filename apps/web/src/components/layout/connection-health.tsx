import { Button } from '@clara/ui/components/button'
import { cn } from '@clara/ui/lib/utils'
import { useClaraConnection, useClaraEvents } from '@clara/sdk-react'

/**
 * Stream-health control for the app header. A healthy stream renders nothing, so
 * the chrome assumes the normal case; a stream that is still opening, has
 * dropped, or is offline becomes a Retry button so recovery is one tap away from
 * any surface.
 */
export function ConnectionHealth({ className }: { className?: string }) {
  const { reconnect, reconnecting } = useClaraConnection()
  const { state } = useClaraEvents()

  if (state === 'live') return null

  const pending = reconnecting || state === 'connecting'
  const label = pending ? 'Reconnecting' : 'Retry'

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => void reconnect()}
      disabled={reconnecting}
      title={pending ? 'Reconnecting to the harness' : 'Reconnect to the harness'}
      className={cn(
        'flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors',
        'outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70',
        'md:h-7 md:min-w-0 md:px-1.5',
        pending
          ? 'text-muted-foreground'
          : 'text-muted-foreground hover:state-hover hover:text-foreground',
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
    </Button>
  )
}
