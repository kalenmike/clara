import { ArrowSquareOutIcon, QrCodeIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type { PanelSnapshot } from '@clara/shared-types'
import type { PairingTransport } from '../../lib/client-pairing.ts'
import type { SetupState } from '../../lib/onboarding.ts'
import { useClientPairing } from '../../lib/use-client-pairing.ts'
import { PairClientContent, PairClientFooter } from '../pair-client-views.tsx'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { Heading, List, ListItem, Text, TextLink } from '@clara/ui/components/typography'

const LOCAL_ONLY: PairingTransport[] = ['local']
const RELAY_AND_LOCAL: PairingTransport[] = ['relay', 'local']

export function ClientStep({
  snapshot,
  setup,
  now,
  onChanged,
}: {
  snapshot: PanelSnapshot
  setup: SetupState
  now: number
  onChanged: () => void
}) {
  const devices = snapshot.devices.filter((device) => device.revokedAt === undefined)
  const webUrl = snapshot.config.pairingBaseUrl.value.replace(/\/+$/, '')
  const localDefault = /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(webUrl)
  const flow = useClientPairing({
    open: true,
    snapshot,
    now,
    onChanged,
    initialTransport: setup.path === 'relay' ? 'relay' : 'local',
    allowedTransports: setup.path === 'relay' ? RELAY_AND_LOCAL : LOCAL_ONLY,
  })

  return (
    <div className="space-y-4">
      <div>
        <Heading level={3} variant="body" className="leading-normal">
          Pair a client
        </Heading>
        <Text variant="caption" tone="muted" className="mt-1">
          Create a one-time link or QR code, then open it on the phone, tablet, or browser you want
          to use. The code enrolls one device.
        </Text>
      </div>

      <PairedClients devices={devices} webUrl={webUrl} />

      {setup.path === 'local' && localDefault ? (
        <Notice>
          This pairing link points at loopback, so it only works on this machine. To pair another
          device, go back and set a Web URL the device can reach.
        </Notice>
      ) : null}

      <div className="overflow-hidden rounded-popover border border-border">
        <div className="panel-setup-body">
          <PairClientContent flow={flow} now={now} />
        </div>
        <PairClientFooter flow={flow} />
      </div>
    </div>
  )
}

function PairedClients({ devices, webUrl }: { devices: PanelSnapshot['devices']; webUrl: string }) {
  if (devices.length === 0) {
    return (
      <div className="flex items-start gap-2 rounded-popover border border-border bg-muted p-3">
        <QrCodeIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <Text as="span" variant="caption">
          No client is paired yet. Create a code below, or dismiss this setup and use Clients → Pair
          Client later.
        </Text>
      </div>
    )
  }

  return (
    <div className="rounded-popover border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
      <div className="flex flex-wrap items-center gap-2">
        <Text variant="caption" weight="semibold">
          Paired clients
        </Text>
        <StatusBadge tone="success">
          {devices.length} {devices.length === 1 ? 'device' : 'devices'}
        </StatusBadge>
      </div>
      <List plain className="mt-2 space-y-1">
        {devices.map((device) => (
          <ListItem key={device.id} className="flex flex-wrap items-center gap-2">
            <Text as="span" variant="caption" weight="medium">
              {device.alias ?? device.label}
            </Text>
            <Text as="span" variant="caption" font="mono" tone="muted">
              {device.id.slice(0, 8)}
            </Text>
            <Text as="span" variant="caption" tone="muted">
              {device.transport ?? 'not connected'}
            </Text>
          </ListItem>
        ))}
      </List>
      <Button asChild variant="outline" className="mt-2">
        <TextLink
          href={webUrl}
          target="_blank"
          rel="noreferrer"
          variant="quiet"
          className="hover:no-underline"
        >
          <ArrowSquareOutIcon className="size-3.5" aria-hidden="true" />
          Open Clara
        </TextLink>
      </Button>
    </div>
  )
}
