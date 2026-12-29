import { useNavigate } from 'react-router'
import { toast } from '@clara/ui/components/sonner'
import { Alert, AlertDescription, AlertTitle } from '@clara/ui/components/alert'
import { Button } from '@clara/ui/components/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Separator } from '@clara/ui/components/separator'
import { Text } from '@clara/ui/components/typography'
import { harnessHostSummary } from '@clara/shared-types'
import { useHarnesses } from '@/features/spaces/use-spaces'
import { connectionUrl } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { useClaraEvents } from '@clara/sdk-react'
import { useClaraPush } from '@clara/sdk-react'
import {
  SpinnerIcon,
  SignOutIcon,
  ArrowsClockwiseIcon,
  HardDrivesIcon,
} from '@phosphor-icons/react'

export function ServerCard({ simplified }: { simplified: boolean }) {
  const navigate = useNavigate()
  const { config, hub, disconnect, reconnect, reconnecting, reconnectError, relayStatus } =
    useClaraConnection()
  const harnessesQuery = useHarnesses()
  const harnesses = harnessesQuery.data ?? []
  const { state: streamState, lastError } = useClaraEvents()
  const push = useClaraPush()

  const signOut = async () => {
    await push.disable()
    disconnect()
    navigate('/connect', { replace: true })
  }

  const retry = async () => {
    const ok = await reconnect()
    if (ok) toast.success('Reconnected to the hub')
    else toast.error('Could not reach the Clara hub. Check that the hub service is running.')
  }

  return (
    <Card id="setting-server">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <HardDrivesIcon className="size-4" /> Server
        </CardTitle>
        {!simplified && (
          <CardDescription>The hub and harness this browser is connected to.</CardDescription>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {!simplified && (
          <>
            <Row label="URL" value={connectionUrl(config)} />
            <Row
              label="Transport"
              value={config ? (config.room === 'local' ? 'Local WebSocket' : 'E2EE relay') : '—'}
            />
            {relayStatus && <Row label="Relay" value={relayStatus.state} />}
            {relayStatus?.error && <Row label="Relay error" value={relayStatus.error} />}
            <Row
              label="Hub"
              value={hub ? `${hub.server.version} (PID ${hub.server.pid})` : 'unknown'}
            />
            <Row
              label="Harnesses"
              value={
                harnessesQuery.isPending
                  ? 'checking…'
                  : harnesses.length === 0
                    ? 'none paired'
                    : `${harnesses.filter((item) => item.online).length} of ${harnesses.length} online`
              }
            />
            {harnesses.map((harness) => {
              const host = harnessHostSummary(harness.host)
              return (
                <Row
                  key={harness.harnessID}
                  label={host ? `${harness.label} · ${host}` : harness.label}
                  value={harnessValue(harness)}
                />
              )
            })}
            <Row label="Stream" value={streamState} />
            {lastError && <Row label="Stream error" value={lastError} />}
            <Separator />
          </>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void retry()} disabled={reconnecting}>
            {reconnecting ? (
              <SpinnerIcon className="size-4 animate-spin" />
            ) : (
              <ArrowsClockwiseIcon className="size-4" />
            )}
            Reconnect
          </Button>
          <Button variant="outline" size="sm" onClick={() => void signOut()}>
            <SignOutIcon className="size-4" /> Disconnect
          </Button>
        </div>
        {reconnectError && (
          <Alert variant="destructive">
            <AlertTitle>Reconnect failed</AlertTitle>
            <AlertDescription>{reconnectError}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <Text as="span" variant="inherit" tone="muted">
        {label}
      </Text>
      <Text as="span" variant="caption" font="mono" className="max-w-[70%] truncate text-right">
        {value}
      </Text>
    </div>
  )
}

function harnessValue(harness: {
  online: boolean
  outdated?: boolean
  protocolVersion?: number
  requiredProtocolVersion?: number
}): string {
  const state = harness.online ? 'online' : 'offline'
  if (harness.outdated !== true) return state
  if (harness.protocolVersion !== undefined && harness.requiredProtocolVersion !== undefined) {
    return `${state} · protocol ${harness.protocolVersion} (needs ${harness.requiredProtocolVersion})`
  }
  return `${state} · adapter outdated`
}
