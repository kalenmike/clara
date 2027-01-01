import { useState, type ReactNode } from 'react'
import type { PanelClientInfo, PanelHarness, PanelSshLink } from '@clara/shared-types'
import { Card } from '@clara/ui/components/card'
import { HostResourceDevice } from '@clara/ui/patterns/host-resources'
import { harnessAdapterRows, type HarnessAdapterRow } from '../lib/harness-adapters.ts'
import { groupHarnessDevices, type HarnessDevice, type HubHost } from '../lib/harness-devices.ts'
import { harnessLifecycleDetail } from '../lib/harness-lifecycle.ts'
import { PEEK_MASK } from '../lib/peek.ts'
import { createRunnerCaches } from '../lib/runner-details.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { useHarnessAdapters } from '../lib/use-harness-adapters.ts'
import type { SshLinksState } from '../lib/use-ssh-links.ts'
import type { AdapterForward } from './adapter-lifecycle-button.tsx'
import { AdapterMiniCard } from './adapter-mini-card.tsx'
import { DeviceRunnerCard } from './device-runner-card.tsx'
import { HarnessAdapterDialog } from './harness-adapter-dialog.tsx'
import { HarnessAdapterConfirms, HarnessAdapterNotices } from './harness-adapter-notices.tsx'
import { HostForward } from './host-forward.tsx'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { List, ListItem, Text } from '@clara/ui/components/typography'

/**
 * Every machine or container running a paired adapter, each in its own
 * full-width card: any reverse forward the hub keeps to it, its resources, and
 * a mini card for each adapter on it, ending with the device's runner card.
 * The hub's own machine is always listed, with or without adapters. Forgotten adapters have no live device, so they collect at the bottom where
 * they can still be deleted.
 */
export function HarnessDevicesList({
  harnesses,
  clients,
  enabled,
  sshLinks,
  hub,
  active = false,
  now,
  onChanged,
}: {
  harnesses: PanelHarness[]
  clients: PanelClientInfo[]
  enabled: boolean
  sshLinks: SshLinksState
  /** The machine that runs the hub. */
  hub?: HubHost
  /** Poll each device runner only while the Devices tab is showing. */
  active?: boolean
  now: number
  onChanged: () => void
}) {
  const { masked, redact } = usePeek()
  const adapters = useHarnessAdapters({ harnesses, enabled, onChanged })
  // Held here so a closed runner modal keeps what it already fetched.
  const [runnerCaches] = useState(createRunnerCaches)
  const [dialogId, setDialogId] = useState<string>()
  const [forgetId, setForgetId] = useState<string>()
  const [deleteId, setDeleteId] = useState<string>()

  const devices = groupHarnessDevices(harnesses, sshLinks.links ?? [], hub)
  const rows = harnessAdapterRows(harnesses, clients)
  const rowById = new Map(rows.map((row) => [row.harness.id, row]))
  const forgotten = rows.filter((row) => row.forgotten)
  const forwards = forwardsByHarness(sshLinks.links ?? [])

  const dialogRow = dialogId ? rowById.get(dialogId) : undefined
  const forgetHarness = harnesses.find((item) => item.id === forgetId)
  const deleteHarness = harnesses.find((item) => item.id === deleteId)

  const renderCards = (cardRows: HarnessAdapterRow[], trailing?: ReactNode, local = false) => (
    <List
      plain
      className="mt-3 flex flex-wrap gap-2"
      aria-label={cardRows.length > 0 ? 'Adapters' : 'Runner'}
    >
      {cardRows.map((row) => (
        <AdapterMiniCard
          key={row.harness.id}
          row={row}
          forward={forwards.get(row.harness.harnessId)}
          local={local}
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
          onLocalStart={(connection) => void adapters.runLifecycle(connection, 'start')}
          onLocalStop={(connection) => void adapters.runLifecycle(connection, 'stop')}
        />
      ))}
      {trailing}
    </List>
  )

  return (
    <>
      {sshLinks.error ? <Notice tone="danger">{redact(sshLinks.error)}</Notice> : null}
      <HarnessAdapterNotices adapters={adapters} />

      {!harnesses.some((item) => !item.forgottenAt) && forgotten.length === 0 ? (
        <DeviceCard>
          <EmptyState>No harness adapter is paired yet. Choose Pair harness to add one.</EmptyState>
        </DeviceCard>
      ) : null}
      {devices.length > 0 || forgotten.length > 0 ? (
        <List plain className="grid grid-cols-1 gap-3" aria-label="Devices">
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
                <DeviceRunnerCard
                  device={device}
                  caches={runnerCaches}
                  active={active}
                  now={now}
                />,
                device.hub !== undefined
              )}
            </DeviceRow>
          ))}
          {forgotten.length > 0 ? (
            <ListItem>
              <DeviceCard>
                <Text as="div" variant="body" weight="medium" tone="muted">
                  Forgotten
                </Text>
                {renderCards(forgotten)}
              </DeviceCard>
            </ListItem>
          ) : null}
        </List>
      ) : null}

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
    </>
  )
}

/** One standalone, full-width card in the Devices list. */
function DeviceCard({ children }: { children: ReactNode }) {
  return (
    <Card>
      <div className="min-w-0 px-(--card-spacing)">{children}</div>
    </Card>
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
  const header = device.forwards.map((link) => (
    <HostForward
      key={link.id}
      link={link}
      pending={sshLinks.pending}
      onOpen={() => void sshLinks.open(link)}
      onClose={() => void sshLinks.close(link)}
      onRefresh={() => void sshLinks.refresh(link)}
      onRemove={() => void sshLinks.remove(link)}
    />
  ))
  const lifecycleError = device.harnesses.find((harness) => harness.lifecycle?.state === 'error')
  const neutralState =
    device.status === 'stopped' || device.status === 'starting' || device.status === 'stopping'
      ? device.status
      : undefined

  if (lifecycleError || neutralState) {
    // Narrowed below for the custom neutral/progress/error header.
    const label = lifecycleError
      ? `Error: ${harnessLifecycleDetail(lifecycleError.lifecycle) || 'The adapter reported an error.'}`
      : neutralState === 'stopped'
        ? 'Offline: stopped intentionally'
        : neutralState === 'starting'
          ? 'Starting'
          : 'Stopping'
    const dot =
      lifecycleError || device.status === 'error'
        ? 'bg-status-danger'
        : neutralState === 'starting' || neutralState === 'stopping'
          ? 'bg-status-info'
          : 'bg-muted-foreground'
    const connectionType = device.connectionType
    const container =
      device.resources !== undefined &&
      (device.resources.cpu.source === 'cgroup' || device.resources.memory.source === 'cgroup')

    return (
      <ListItem>
        <DeviceCard>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-block size-2 shrink-0 rounded-full ${dot}`}
              role="img"
              aria-label={label}
              title={label}
              data-status={lifecycleError ? 'error' : neutralState}
            />
            <Text as="span" variant="body" weight="medium" className="break-all">
              {device.hostname}
            </Text>
            <StatusBadge tone="neutral">{connectionType}</StatusBadge>
            {container ? <StatusBadge tone="info">container</StatusBadge> : null}
            {device.hub ? <StatusBadge tone="info">Hub</StatusBadge> : null}
          </div>
          {header}
          {children}
        </DeviceCard>
      </ListItem>
    )
  }

  return (
    <ListItem>
      <DeviceCard>
        <HostResourceDevice
          hostname={device.hostname}
          connectionType={device.connectionType}
          status={
            device.status === 'online' || device.status === 'error' ? device.status : 'offline'
          }
          resources={device.resources}
          now={now}
          masked={masked}
          mask={PEEK_MASK}
          badge={device.hub ? <StatusBadge tone="info">Hub</StatusBadge> : null}
          header={header}
        >
          {children}
        </HostResourceDevice>
      </DeviceCard>
    </ListItem>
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
