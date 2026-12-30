import { Button } from '@clara/ui/components/button'
import { cn } from '@clara/ui/lib/utils'
import { useClaraConnection } from '@clara/sdk-react'

/**
 * Hub-connection control for the app header. An open hub transport renders
 * nothing, so the chrome assumes the normal case; a transport that is opening or
 * has dropped becomes a Retry button so recovery is one tap away from any
 * surface. Harness trouble never shows here: the harness banner reports it.
 */
export function ConnectionHealth({ className }: { className?: string }) {
  // `relayStatus` is the hub WebSocket status on both local and relay transports.
  const { reconnect, reconnecting, relayStatus } = useClaraConnection()

  if (!relayStatus) return null
  const { state } = relayStatus
  if (state === 'open' && !reconnecting) return null

  const pending = reconnecting || state === 'idle' || state === 'connecting'
  const label = pending ? 'Reconnecting' : 'Retry'

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => void reconnect()}
      disabled={reconnecting}
      title={pending ? 'Reconnecting to the hub' : 'Reconnect to the hub'}
      className={cn(
        'flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-control px-2 font-medium transition-colors',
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
