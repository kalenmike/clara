import { Button } from '@clara/ui/components/button'
import { TerminalWindowIcon } from '@phosphor-icons/react'

export function RunningLocalUnavailable({ onShowRemote }: { onShowRemote?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
      <TerminalWindowIcon className="size-6 text-muted-foreground" />
      <h2 className="mt-3 text-sm font-semibold">Local machine unavailable</h2>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">
        Open the Clara Desktop app, or connect to the hub from the hub host over its loopback
        address, to see activity on this machine. Remote shows online devices in your pinned Spaces.
      </p>
      {onShowRemote ? (
        <Button size="sm" variant="outline" className="mt-4" onClick={onShowRemote}>
          View Remote
        </Button>
      ) : null}
    </div>
  )
}

export function RunningLocalUnavailableNotice() {
  return (
    <div
      role="status"
      className="rounded-lg border border-dashed px-4 py-3 text-xs text-muted-foreground"
    >
      <span className="font-medium text-foreground">Local machine unavailable.</span> Showing remote
      devices only. Open the Clara Desktop app, or connect to the hub from the hub host over its
      loopback address, to see activity on this machine too.
    </div>
  )
}

export function RunningThreadsUnavailable() {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
      <TerminalWindowIcon className="size-6 text-muted-foreground" />
      <h2 className="mt-3 text-sm font-semibold">Running Threads unavailable</h2>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">
        This hub does not report running Threads yet. Update the hub to see running Threads here.
      </p>
    </div>
  )
}

export function RunningLocalNoDevice({
  hostname,
  onShowRemote,
}: {
  hostname: string
  onShowRemote?: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
      <TerminalWindowIcon className="size-6 text-muted-foreground" />
      <h2 className="mt-3 text-sm font-semibold">No local adapter is online</h2>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">
        No online adapter reports <span className="font-medium text-foreground">{hostname}</span> as
        its machine. Start an adapter here, or choose Remote to see other devices.
      </p>
      {onShowRemote ? (
        <Button size="sm" variant="outline" className="mt-4" onClick={onShowRemote}>
          View Remote
        </Button>
      ) : null}
    </div>
  )
}
