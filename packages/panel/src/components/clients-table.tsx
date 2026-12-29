import { UsersIcon } from '@phosphor-icons/react'
import type { PanelClientInfo, PanelDeviceInfo } from '@clara/shared-types'
import {
  formatBytes,
  formatDuration,
  formatRelative,
  formatTimestamp,
  shortId,
} from '../lib/format.ts'
import { PEEK_MASK } from '../lib/peek.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { SectionCard } from '@clara/ui/patterns/section-card'
import { Text } from '@clara/ui/components/typography'
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@clara/ui/components/table'

export function ClientsTable({
  clients,
  devices,
  now,
}: {
  clients: PanelClientInfo[]
  devices: PanelDeviceInfo[]
  now: number
}) {
  const { masked } = usePeek()
  const withTraffic = clients.some((client) => client.bytesIn !== undefined)
  const pairing = clients.filter((client) => client.kind === 'enroll').length
  const active = clients.length - pairing
  const deviceById = new Map(devices.map((device) => [device.id, device]))
  const deviceFor = (client: PanelClientInfo) =>
    client.deviceId ? deviceById.get(client.deviceId) : undefined
  const fingerprintFor = (client: PanelClientInfo) => {
    const fingerprint = deviceFor(client)?.fingerprint
    if (!fingerprint) return '—'
    return masked ? PEEK_MASK : fingerprint
  }

  return (
    <SectionCard
      as="section"
      title="Connected clients"
      description="Live end-to-end encrypted browser connections linked to paired devices"
      icon={<UsersIcon className="size-4" aria-hidden="true" />}
      action={
        <span className="inline-flex items-center gap-1">
          <StatusBadge tone={active > 0 ? 'info' : 'neutral'}>{active} active</StatusBadge>
          {pairing > 0 ? <StatusBadge tone="warning">{pairing} pairing</StatusBadge> : null}
        </span>
      }
    >
      <div className="space-y-1">
        {clients.length === 0 ? (
          <EmptyState>No paired clients are connected right now.</EmptyState>
        ) : (
          <TableContainer className="-mx-1 overflow-x-auto">
            <Table size="caption" className="min-w-[1120px] border-collapse text-left">
              <TableHeader>
                <TableRow className="uppercase tracking-wide text-muted-foreground">
                  <TableHead scope="col" className="px-1 py-2">
                    Transport
                  </TableHead>
                  <TableHead scope="col" className="px-1 py-2">
                    Connection
                  </TableHead>
                  <TableHead scope="col" className="px-1 py-2">
                    Paired device
                  </TableHead>
                  <TableHead scope="col" className="px-1 py-2">
                    Fingerprint
                  </TableHead>
                  <TableHead scope="col" className="px-1 py-2">
                    Device class
                  </TableHead>
                  <TableHead scope="col" className="px-1 py-2">
                    Connected
                  </TableHead>
                  <TableHead scope="col" className="px-1 py-2">
                    Last seen
                  </TableHead>
                  <TableHead scope="col" className="px-1 py-2">
                    Idle
                  </TableHead>
                  <TableHead scope="col" className="px-1 py-2 text-right">
                    In flight
                  </TableHead>
                  {withTraffic ? (
                    <>
                      <TableHead scope="col" className="px-1 py-2 text-right">
                        Requests
                      </TableHead>
                      <TableHead scope="col" className="px-1 py-2 text-right">
                        In
                      </TableHead>
                      <TableHead scope="col" className="px-1 py-2 text-right">
                        Out
                      </TableHead>
                    </>
                  ) : null}
                  <TableHead scope="col" className="px-1 py-2">
                    Desk hold
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {clients.map((client) => (
                  <TableRow
                    key={`${client.transport}:${client.sid}`}
                    className="border-t border-border"
                  >
                    <TableCell className="px-1 py-2">
                      <StatusBadge
                        tone={
                          client.transport === 'local'
                            ? 'info'
                            : client.transport === 'forward'
                              ? 'success'
                              : 'neutral'
                        }
                      >
                        {client.transport}
                      </StatusBadge>
                    </TableCell>
                    <TableCell className="px-1 py-2" title={masked ? undefined : client.sid}>
                      <Text as="span" variant="inherit" font="mono">
                        {masked ? PEEK_MASK : shortId(client.sid)}
                      </Text>
                    </TableCell>
                    <TableCell
                      className="px-1 py-2"
                      title={
                        client.kind === 'enroll'
                          ? 'Pairing connection'
                          : masked
                            ? undefined
                            : (client.deviceId ?? 'Not enrolled')
                      }
                    >
                      {client.kind === 'enroll' ? (
                        <StatusBadge tone="warning">Pairing</StatusBadge>
                      ) : (
                        <>
                          <Text as="div" variant="inherit" weight="medium">
                            {deviceFor(client)?.alias ??
                              client.deviceLabel ??
                              (client.deviceId ? 'Unknown device' : 'Unpaired client')}
                          </Text>
                          <Text as="div" variant="micro" font="mono" tone="muted">
                            {client.deviceId
                              ? masked
                                ? PEEK_MASK
                                : shortId(client.deviceId)
                              : '—'}
                          </Text>
                        </>
                      )}
                    </TableCell>
                    <TableCell
                      className="px-1 py-2"
                      title={masked ? undefined : deviceFor(client)?.fingerprint}
                    >
                      <Text as="span" variant="inherit" font="mono">
                        {fingerprintFor(client)}
                      </Text>
                    </TableCell>
                    <TableCell className="px-1 py-2 capitalize">
                      {client.kind === 'enroll' ? '—' : (client.deviceClass ?? 'Unknown')}
                    </TableCell>
                    <TableCell className="px-1 py-2" title={formatTimestamp(client.connectedAt)}>
                      {formatRelative(client.connectedAt, now)}
                    </TableCell>
                    <TableCell className="px-1 py-2" title={formatTimestamp(client.lastSeenAt)}>
                      {formatRelative(client.lastSeenAt, now)}
                    </TableCell>
                    <TableCell className="px-1 py-2">{formatDuration(client.idleMs)}</TableCell>
                    <TableCell className="px-1 py-2 text-right tabular-nums">
                      {client.requests}
                    </TableCell>
                    {withTraffic ? (
                      <>
                        <TableCell className="px-1 py-2 text-right tabular-nums">
                          {client.requestsTotal ?? '—'}
                        </TableCell>
                        <TableCell className="px-1 py-2 text-right tabular-nums">
                          {client.bytesIn === undefined ? '—' : formatBytes(client.bytesIn)}
                        </TableCell>
                        <TableCell className="px-1 py-2 text-right tabular-nums">
                          {client.bytesOut === undefined ? '—' : formatBytes(client.bytesOut)}
                        </TableCell>
                      </>
                    ) : null}
                    <TableCell className="px-1 py-2">
                      {client.holdPhone ? <StatusBadge tone="warning">Held</StatusBadge> : '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
        <Text variant="caption" tone="muted" className="pt-2">
          Each connection gets a random ID. A pairing connection closes once enrollment completes;
          it carries no device until then. For paired devices, compare the short device id or
          fingerprint with Paired devices when labels match; the fingerprint identifies the key
          without revealing it. Harness adapter connections are listed under Harness. Traffic
          counters are omitted while monitoring is off.
        </Text>
      </div>
    </SectionCard>
  )
}
