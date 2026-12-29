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
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-[1120px] border-collapse text-left text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  <th scope="col" className="px-1 py-2 font-medium">
                    Transport
                  </th>
                  <th scope="col" className="px-1 py-2 font-medium">
                    Connection
                  </th>
                  <th scope="col" className="px-1 py-2 font-medium">
                    Paired device
                  </th>
                  <th scope="col" className="px-1 py-2 font-medium">
                    Fingerprint
                  </th>
                  <th scope="col" className="px-1 py-2 font-medium">
                    Device class
                  </th>
                  <th scope="col" className="px-1 py-2 font-medium">
                    Connected
                  </th>
                  <th scope="col" className="px-1 py-2 font-medium">
                    Last seen
                  </th>
                  <th scope="col" className="px-1 py-2 font-medium">
                    Idle
                  </th>
                  <th scope="col" className="px-1 py-2 text-right font-medium">
                    In flight
                  </th>
                  {withTraffic ? (
                    <>
                      <th scope="col" className="px-1 py-2 text-right font-medium">
                        Requests
                      </th>
                      <th scope="col" className="px-1 py-2 text-right font-medium">
                        In
                      </th>
                      <th scope="col" className="px-1 py-2 text-right font-medium">
                        Out
                      </th>
                    </>
                  ) : null}
                  <th scope="col" className="px-1 py-2 font-medium">
                    Desk hold
                  </th>
                </tr>
              </thead>
              <tbody>
                {clients.map((client) => (
                  <tr key={`${client.transport}:${client.sid}`} className="border-t border-border">
                    <td className="px-1 py-2">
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
                    </td>
                    <td className="px-1 py-2 font-mono" title={masked ? undefined : client.sid}>
                      {masked ? PEEK_MASK : shortId(client.sid)}
                    </td>
                    <td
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
                          <div className="font-medium">
                            {deviceFor(client)?.alias ??
                              client.deviceLabel ??
                              (client.deviceId ? 'Unknown device' : 'Unpaired client')}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {client.deviceId
                              ? masked
                                ? PEEK_MASK
                                : shortId(client.deviceId)
                              : '—'}
                          </div>
                        </>
                      )}
                    </td>
                    <td
                      className="px-1 py-2 font-mono"
                      title={masked ? undefined : deviceFor(client)?.fingerprint}
                    >
                      {fingerprintFor(client)}
                    </td>
                    <td className="px-1 py-2 capitalize">
                      {client.kind === 'enroll' ? '—' : (client.deviceClass ?? 'Unknown')}
                    </td>
                    <td
                      className="px-1 py-2 text-foreground"
                      title={formatTimestamp(client.connectedAt)}
                    >
                      {formatRelative(client.connectedAt, now)}
                    </td>
                    <td
                      className="px-1 py-2 text-foreground"
                      title={formatTimestamp(client.lastSeenAt)}
                    >
                      {formatRelative(client.lastSeenAt, now)}
                    </td>
                    <td className="px-1 py-2 text-foreground">{formatDuration(client.idleMs)}</td>
                    <td className="px-1 py-2 text-right tabular-nums">{client.requests}</td>
                    {withTraffic ? (
                      <>
                        <td className="px-1 py-2 text-right tabular-nums">
                          {client.requestsTotal ?? '—'}
                        </td>
                        <td className="px-1 py-2 text-right tabular-nums">
                          {client.bytesIn === undefined ? '—' : formatBytes(client.bytesIn)}
                        </td>
                        <td className="px-1 py-2 text-right tabular-nums">
                          {client.bytesOut === undefined ? '—' : formatBytes(client.bytesOut)}
                        </td>
                      </>
                    ) : null}
                    <td className="px-1 py-2">
                      {client.holdPhone ? <StatusBadge tone="warning">Held</StatusBadge> : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="pt-2 text-xs text-muted-foreground">
          Each connection gets a random ID. A pairing connection closes once enrollment completes;
          it carries no device until then. For paired devices, compare the short device id or
          fingerprint with Paired devices when labels match; the fingerprint identifies the key
          without revealing it. Harness adapter connections are listed under Harness. Traffic
          counters are omitted while monitoring is off.
        </p>
      </div>
    </SectionCard>
  )
}
