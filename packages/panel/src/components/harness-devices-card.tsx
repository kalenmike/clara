import { useState, type ReactNode } from 'react'
import { DevicesIcon } from '@phosphor-icons/react'
import type { PanelClientInfo, PanelHarness, PanelSshLink } from '@clara/shared-types'
import { HostResourceDevice } from '@clara/ui/patterns/host-resources'
import { harnessAdapterRows, type HarnessAdapterRow } from '../lib/harness-adapters.ts'
import { groupHarnessDevices, type HarnessDevice } from '../lib/harness-devices.ts'
import { PEEK_MASK } from '../lib/peek.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { useHarnessAdapters } from '../lib/use-harness-adapters.ts'
import type { SshLinksState } from '../lib/use-ssh-links.ts'
import type { AdapterForward } from './adapter-lifecycle-button.tsx'
import { AdapterMiniCard } from './adapter-mini-card.tsx'
import { DeviceRunnerCard } from './device-runner-card.tsx'
import { HarnessAdapterDialog } from './harness-adapter-dialog.tsx'
import { HarnessAdapterConfirms, HarnessAdapterNotices } from './harness-adapter-notices.tsx'
import { HostForward } from './host-forward.tsx'
import { Badge, CardBody, PanelCard, EmptyState, Notice } from './primitives.tsx'

/**
 * Every machine or container running a paired adapter: any reverse forward the
 * hub keeps to it, its resources, and a mini card for each adapter on it.
 * Forgotten adapters have no live device, so they collect at the bottom where
 * they can still be deleted.
 */
export function HarnessDevicesCard({
  harnesses,
  clients,
  enabled,
  sshLinks,
  active = false,
  now,
  onChanged,
}: {
  harnesses: PanelHarness[]
  clients: PanelClientInfo[]
  enabled: boolean
  sshLinks: SshLinksState
  /** Poll each device runner only while the Devices tab is showing. */
  active?: boolean
  now: number
  onChanged: () => void
}) {
  const { masked, redact } = usePeek()
  const adapters = useHarnessAdapters({ harnesses, enabled, onChanged })
  const [dialogId, setDialogId] = useState<string>()
  const [forgetId, setForgetId] = useState<string>()
  const [deleteId, setDeleteId] = useState<string>()

  const devices = groupHarnessDevices(harnesses, sshLinks.links ?? [])
  const rows = harnessAdapterRows(harnesses, clients)
  const rowById = new Map(rows.map((row) => [row.harness.id, row]))
  const forgotten = rows.filter((row) => row.forgotten)
  const forwards = forwardsByHarness(sshLinks.links ?? [])

  const devicesOnline = devices.filter((device) => device.status === 'online').length
  const adaptersOnline = harnesses.filter((item) => item.online && !item.forgottenAt).length
  const dialogRow = dialogId ? rowById.get(dialogId) : undefined
  const forgetHarness = harnesses.find((item) => item.id === forgetId)
  const deleteHarness = harnesses.find((item) => item.id === deleteId)

  const renderCards = (cardRows: HarnessAdapterRow[], trailing?: ReactNode) => (
    <ul className="mt-3 flex flex-wrap gap-2" aria-label="Adapters">
      {cardRows.map((row) => (
        <AdapterMiniCard
          key={row.harness.id}
          row={row}
          forward={forwards.get(row.harness.harnessId)}
          enabled={enabled}
          installInfo={adapters.installInfo}
          pending={adapters.pending}
          forwardPending={sshLinks.pending}
          updating={adapters.update?.id === row.harness.id}
          now={now}
          onSettings={(id) => setDialogId(id)}
          onTest={(connection) => void adapters.runTest(connection)}
          onUpdate={(connection, to) => adapters.setUpdateTarget({ connection, to })}
          onStart={({ link, adapter }) => void sshLinks.startAdapter(link, adapter.harnessId)}
          onStop={({ link, adapter }) => void sshLinks.stopAdapter(link, adapter.harnessId)}
        />
      ))}
      {trailing}
    </ul>
  )

  return (
    <PanelCard
      title="Devices"
      description="Machines running each adapter, their resources, the adapters on them, and their runner"
      icon={<DevicesIcon className="size-4" aria-hidden="true" />}
      action={
        <span className="inline-flex items-center gap-1">
          <Badge tone={devicesOnline > 0 ? 'info' : 'neutral'}>
            {devicesOnline} {devicesOnline === 1 ? 'device' : 'devices'} online
          </Badge>
          <Badge tone={adaptersOnline > 0 ? 'info' : 'neutral'}>
            {adaptersOnline} {adaptersOnline === 1 ? 'adapter' : 'adapters'} online
          </Badge>
        </span>
      }
    >
      <CardBody>
        {sshLinks.error ? <Notice tone="danger">{redact(sshLinks.error)}</Notice> : null}
        <HarnessAdapterNotices adapters={adapters} />

        {devices.length === 0 && forgotten.length === 0 ? (
          <EmptyState>
            No harness adapter is paired yet. Use Pair Harness, then install the adapter on the
            machine that runs it. Each device appears here with its adapters.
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
              >
                {renderCards(
                  device.harnesses.flatMap((item) => {
                    const row = rowById.get(item.id)
                    return row ? [row] : []
                  }),
                  <DeviceRunnerCard device={device} active={active} now={now} />
                )}
              </DeviceRow>
            ))}
            {forgotten.length > 0 ? (
              <li className="py-3 first:pt-0 last:pb-0">
                <div className="text-sm font-medium text-muted-foreground">Forgotten</div>
                {renderCards(forgotten)}
              </li>
            ) : null}
          </ul>
        )}

        <HarnessAdapterDialog
          open={dialogRow != null}
          row={dialogRow}
          enabled={enabled}
          now={now}
          onClose={() => setDialogId(undefined)}
          onChanged={onChanged}
          onForget={(item) => setForgetId(item.id)}
          onDelete={(item) => setDeleteId(item.id)}
        />
        <HarnessAdapterConfirms
          adapters={adapters}
          forgetHarness={forgetHarness}
          deleteHarness={deleteHarness}
          onForgetDone={() => setForgetId(undefined)}
          onDeleteDone={() => setDeleteId(undefined)}
        />
      </CardBody>
    </PanelCard>
  )
}

function DeviceRow({
  device,
  sshLinks,
  masked,
  now,
  children,
}: {
  device: HarnessDevice
  sshLinks: SshLinksState
  masked: boolean
  now: number
  children: ReactNode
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
        header={device.forwards.map((link) => (
          <HostForward
            key={link.id}
            link={link}
            pending={sshLinks.pending}
            onOpen={() => void sshLinks.open(link)}
            onClose={() => void sshLinks.close(link)}
            onRefresh={() => void sshLinks.refresh(link)}
            onRemove={() => void sshLinks.remove(link)}
          />
        ))}
      >
        {children}
      </HostResourceDevice>
    </li>
  )
}

/** Index each adapter the hub controls over a reverse forward by harness id. */
function forwardsByHarness(links: readonly PanelSshLink[]): Map<string, AdapterForward> {
  const map = new Map<string, AdapterForward>()
  for (const link of links) {
    for (const adapter of link.adapters) map.set(adapter.harnessId, { link, adapter })
  }
  return map
}
