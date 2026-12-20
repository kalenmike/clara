import { DevicesIcon } from '@phosphor-icons/react'
import type { PanelHarness } from '@clara/shared-types'
import { HostResourceDevice } from '@clara/ui/patterns/host-resources'
import { groupHarnessDevices, type HarnessDevice } from '../lib/harness-devices.ts'
import { PEEK_MASK } from '../lib/peek.ts'
import { usePeek } from '../lib/peek-context.tsx'
import type { SshLinksState } from '../lib/use-ssh-links.ts'
import { HarnessLogo } from './harness-logo.tsx'
import { HostForward } from './host-forward.tsx'
import { Badge, CardBody, PanelCard, EmptyState, Notice } from './primitives.tsx'

export function HarnessDevicesCard({
  harnesses,
  sshLinks,
  now,
  highlightedHarnessId,
  onHoverHarness,
}: {
  harnesses: PanelHarness[]
  sshLinks: SshLinksState
  now: number
  highlightedHarnessId?: string
  onHoverHarness?: (id: string | undefined) => void
}) {
  const { masked, redact } = usePeek()
  const devices = groupHarnessDevices(harnesses, sshLinks.links ?? [])
  const online = devices.filter((device) => device.status === 'online').length
  const noun = devices.length === 1 ? 'device' : 'devices'

  return (
    <PanelCard
      title="Devices"
      description="CPU, memory, and disk on the machine or container running each adapter"
      icon={<DevicesIcon className="size-4" aria-hidden="true" />}
      action={
        <Badge tone={online > 0 ? 'info' : 'neutral'}>
          {devices.length} {noun}
          {devices.length > 0 ? ` · ${online} online` : ''}
        </Badge>
      }
    >
      <CardBody>
        {sshLinks.error ? <Notice tone="danger">{redact(sshLinks.error)}</Notice> : null}
        {devices.length === 0 ? (
          <EmptyState>
            Devices appear once a harness adapter is paired. Each card follows the machine or
            container the adapter runs on.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {devices.map((device) => (
              <DeviceRow
                key={device.key}
                device={device}
                sshLinks={sshLinks}
                masked={masked}
                now={now}
                highlightedHarnessId={highlightedHarnessId}
                onHoverHarness={onHoverHarness}
              />
            ))}
          </ul>
        )}
      </CardBody>
    </PanelCard>
  )
}

function DeviceRow({
  device,
  sshLinks,
  masked,
  now,
  highlightedHarnessId,
  onHoverHarness,
}: {
  device: HarnessDevice
  sshLinks: SshLinksState
  masked: boolean
  now: number
  highlightedHarnessId?: string
  onHoverHarness?: (id: string | undefined) => void
}) {
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <HostResourceDevice
        hostname={device.hostname}
        connectionType={device.connectionType}
        status={device.status}
        resources={device.resources}
        now={now}
        masked={masked}
        mask={PEEK_MASK}
      >
        {device.forwards.map((link) => (
          <HostForward
            key={link.id}
            link={link}
            pending={sshLinks.pending}
            onOpen={() => void sshLinks.open(link)}
            onClose={() => void sshLinks.close(link)}
            onRefresh={() => void sshLinks.refresh(link)}
            onRemove={() => void sshLinks.remove(link)}
            onStartAdapter={(harnessId) => void sshLinks.startAdapter(link, harnessId)}
            onStopAdapter={(harnessId) => void sshLinks.stopAdapter(link, harnessId)}
          />
        ))}

        <HarnessLogos
          harnesses={device.harnesses}
          highlightedHarnessId={highlightedHarnessId}
          onHoverHarness={onHoverHarness}
        />
      </HostResourceDevice>
    </li>
  )
}

function HarnessLogos({
  harnesses,
  highlightedHarnessId,
  onHoverHarness,
}: {
  harnesses: PanelHarness[]
  highlightedHarnessId?: string
  onHoverHarness?: (id: string | undefined) => void
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {harnesses.map((harness) => (
        <span
          key={harness.harnessId}
          className={`inline-flex items-center rounded-md border bg-muted/40 p-1 ${
            highlightedHarnessId === harness.id
              ? 'border-primary ring-1 ring-primary'
              : 'border-border'
          }`}
          title={`${harness.label} · ${harness.kind}${harness.online ? '' : ' · offline'}`}
          onMouseEnter={() => onHoverHarness?.(harness.id)}
          onMouseLeave={() => onHoverHarness?.(undefined)}
        >
          <HarnessLogo kind={harness.kind} />
        </span>
      ))}
    </div>
  )
}
