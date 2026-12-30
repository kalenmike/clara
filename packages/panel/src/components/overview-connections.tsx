import type { PanelClientInfo, PanelDeviceInfo, PanelHarness } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent, CardHeader } from '@clara/ui/components/card'
import { formatRelative, formatTimestamp, shortId } from '../lib/format.ts'
import { PEEK_MASK } from '../lib/peek.ts'
import { usePeek } from '../lib/peek-context.tsx'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { CardLink } from './panel-widgets.tsx'
import { Heading, Text } from '@clara/ui/components/typography'
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@clara/ui/components/table'

const PREVIEW_ROWS = 5

/**
 * Compact overview previews of the full Clients and Harness tables. They keep
 * the four fields an operator scans for and link out to the complete views.
 */
export function ActiveClientsCard({
  clients,
  devices,
  now,
  onOpen,
  onPair,
}: {
  clients: PanelClientInfo[]
  devices: PanelDeviceInfo[]
  now: number
  onOpen: () => void
  onPair: () => void
}) {
  const { masked } = usePeek()
  const deviceById = new Map(devices.map((device) => [device.id, device]))
  const pairing = clients.filter((client) => client.kind === 'enroll').length
  const active = clients.length - pairing
  const visible = clients.slice(0, PREVIEW_ROWS)

  return (
    <Card asChild>
      <section aria-labelledby="overview-clients-title">
        <CardHeader className="flex items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Heading
                level={2}
                id="overview-clients-title"
                variant="body"
                className="leading-normal"
              >
                Active clients
              </Heading>
              <StatusBadge tone={active > 0 ? 'info' : 'neutral'}>{active} active</StatusBadge>
              {pairing > 0 ? <StatusBadge tone="warning">{pairing} pairing</StatusBadge> : null}
            </div>
            <Text variant="caption" tone="muted">
              Live end-to-end encrypted browser sessions
            </Text>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onPair}>
            Pair a client
          </Button>
        </CardHeader>
        <CardContent>
          {visible.length === 0 ? (
            <EmptyState>No clients are connected right now.</EmptyState>
          ) : (
            <TableContainer className="-mx-1 overflow-x-auto">
              <Table size="caption" className="min-w-[26.25rem] border-collapse text-left">
                <TableHeader>
                  <TableRow className="uppercase tracking-wide text-muted-foreground">
                    <TableHead scope="col" className="px-1 py-2">
                      Transport
                    </TableHead>
                    <TableHead scope="col" className="px-1 py-2">
                      Paired device
                    </TableHead>
                    <TableHead scope="col" className="px-1 py-2">
                      Connected
                    </TableHead>
                    <TableHead scope="col" className="px-1 py-2">
                      Last seen
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((client) => {
                    const device = client.deviceId ? deviceById.get(client.deviceId) : undefined
                    const label =
                      device?.alias ??
                      client.deviceLabel ??
                      (client.deviceId ? 'Unknown device' : 'Unpaired client')
                    return (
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
                        <TableCell className="px-1 py-2">
                          {client.kind === 'enroll' ? (
                            <StatusBadge tone="warning">Pairing</StatusBadge>
                          ) : (
                            <>
                              <Text as="div" variant="inherit" weight="medium">
                                {label}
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
                          title={formatTimestamp(client.connectedAt)}
                        >
                          {formatRelative(client.connectedAt, now)}
                        </TableCell>
                        <TableCell className="px-1 py-2" title={formatTimestamp(client.lastSeenAt)}>
                          {formatRelative(client.lastSeenAt, now)}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
        <CardLink onClick={onOpen}>View all</CardLink>
      </section>
    </Card>
  )
}

export function ActiveAdaptersCard({
  clients,
  harnesses,
  now,
  onOpen,
  onPair,
}: {
  clients: PanelClientInfo[]
  harnesses: PanelHarness[]
  now: number
  onOpen: () => void
  onPair: () => void
}) {
  const { masked } = usePeek()
  const harnessById = new Map(harnesses.map((harness) => [harness.harnessId, harness]))
  const visible = clients.slice(0, PREVIEW_ROWS)

  return (
    <Card asChild>
      <section aria-labelledby="overview-adapters-title">
        <CardHeader className="flex items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Heading
                level={2}
                id="overview-adapters-title"
                variant="body"
                className="leading-normal"
              >
                Active adapters
              </Heading>
              <StatusBadge tone={clients.length > 0 ? 'info' : 'neutral'}>
                {clients.length} connected
              </StatusBadge>
            </div>
            <Text variant="caption" tone="muted">
              Live end-to-end encrypted adapter sessions
            </Text>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onPair}>
            Pair a harness
          </Button>
        </CardHeader>
        <CardContent>
          {visible.length === 0 ? (
            <EmptyState>No harness adapter is connected right now.</EmptyState>
          ) : (
            <TableContainer className="-mx-1 overflow-x-auto">
              <Table size="caption" className="min-w-[26.25rem] border-collapse text-left">
                <TableHeader>
                  <TableRow className="uppercase tracking-wide text-muted-foreground">
                    <TableHead scope="col" className="px-1 py-2">
                      Transport
                    </TableHead>
                    <TableHead scope="col" className="px-1 py-2">
                      Harness
                    </TableHead>
                    <TableHead scope="col" className="px-1 py-2">
                      Connected
                    </TableHead>
                    <TableHead scope="col" className="px-1 py-2">
                      Last seen
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((client) => {
                    const harness = client.harnessId ? harnessById.get(client.harnessId) : undefined
                    const identity = harness?.label ?? 'Unknown harness'
                    const identityId = harness?.harnessId ?? client.harnessId ?? client.adapterId
                    return (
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
                        <TableCell className="px-1 py-2">
                          <Text as="div" variant="inherit" weight="medium">
                            {identity}
                          </Text>
                          <Text as="div" variant="micro" font="mono" tone="muted">
                            {identityId ? (masked ? PEEK_MASK : shortId(identityId)) : '—'}
                          </Text>
                        </TableCell>
                        <TableCell
                          className="px-1 py-2"
                          title={formatTimestamp(client.connectedAt)}
                        >
                          {formatRelative(client.connectedAt, now)}
                        </TableCell>
                        <TableCell className="px-1 py-2" title={formatTimestamp(client.lastSeenAt)}>
                          {formatRelative(client.lastSeenAt, now)}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
        <CardLink onClick={onOpen}>View all</CardLink>
      </section>
    </Card>
  )
}
