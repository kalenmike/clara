import { Button } from '@clara/ui/components/button'
import { Heading, Text } from '@clara/ui/components/typography'
import { TerminalWindowIcon } from '@phosphor-icons/react'

export function RunningLocalUnavailable({ onShowRemote }: { onShowRemote?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-popover border border-dashed p-12 text-center">
      <TerminalWindowIcon className="size-6 text-muted-foreground" />
      <Heading level={2} variant="body" className="mt-3 font-semibold tracking-normal">
        Local machine unavailable
      </Heading>
      <Text as="p" variant="caption" tone="muted" className="mt-1 max-w-md">
        Open the Clara Desktop app, or connect to the hub from the hub host over its loopback
        address, to see activity on this machine. Remote shows online devices in your pinned Spaces.
      </Text>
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
    <Text
      as="div"
      role="status"
      variant="caption"
      tone="muted"
      className="rounded-popover border border-dashed px-4 py-3"
    >
      <Text as="span" variant="inherit" weight="medium" className="text-foreground">
        Local machine unavailable.
      </Text>{' '}
      Showing remote devices only. Open the Clara Desktop app, or connect to the hub from the hub
      host over its loopback address, to see activity on this machine too.
    </Text>
  )
}

export function RunningThreadsUnavailable() {
  return (
    <div className="flex flex-col items-center justify-center rounded-popover border border-dashed p-12 text-center">
      <TerminalWindowIcon className="size-6 text-muted-foreground" />
      <Heading level={2} variant="body" className="mt-3 font-semibold tracking-normal">
        Running Threads unavailable
      </Heading>
      <Text as="p" variant="caption" tone="muted" className="mt-1 max-w-md">
        This hub does not report running Threads yet. Update the hub to see running Threads here.
      </Text>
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
    <div className="flex flex-col items-center justify-center rounded-popover border border-dashed p-12 text-center">
      <TerminalWindowIcon className="size-6 text-muted-foreground" />
      <Heading level={2} variant="body" className="mt-3 font-semibold tracking-normal">
        No local adapter is online
      </Heading>
      <Text as="p" variant="caption" tone="muted" className="mt-1 max-w-md">
        No online adapter reports{' '}
        <Text as="span" variant="inherit" weight="medium" className="text-foreground">
          {hostname}
        </Text>{' '}
        as its machine. Start an adapter here, or choose Remote to see other devices.
      </Text>
      {onShowRemote ? (
        <Button size="sm" variant="outline" className="mt-4" onClick={onShowRemote}>
          View Remote
        </Button>
      ) : null}
    </div>
  )
}
