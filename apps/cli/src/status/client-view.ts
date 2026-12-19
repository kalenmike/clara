import type {
  ClientStatusConnection,
  ClientStatusPairing,
  ClientStatusReport,
  DeviceClass,
  PanelConnectionTransport,
} from '@clara/shared-types'
import { bold, dim } from '../ui/color.ts'
import { formatBytes, formatDuration } from '../ui/index.ts'
import { renderTable, type Column } from '../ui/table.ts'

const TRANSPORT_ORDER: readonly PanelConnectionTransport[] = ['local', 'relay', 'forward']
const CLASS_ORDER: readonly string[] = ['desktop', 'mobile', 'unknown']

export type ClientDeviceSummary = {
  deviceId: string
  label: string
  transports: PanelConnectionTransport[]
}

/** A device's panel alias wins over its enrolled label, then its id. */
export function clientDisplayName(
  client: Pick<ClientStatusConnection, 'deviceAlias' | 'deviceLabel' | 'deviceId'>
): string {
  const alias = client.deviceAlias?.trim()
  if (alias) return alias
  const label = client.deviceLabel.trim()
  if (label) return label
  return client.deviceId
}

export function compactDeviceClass(value: DeviceClass | undefined): string {
  return value ?? '-'
}

export function shortConnectionId(sid: string): string {
  return sid.length > 8 ? `${sid.slice(0, 8)}…` : sid
}

/** Group live connections by paired device, keeping first-seen device order. */
export function connectedClientDevices(
  clients: readonly ClientStatusConnection[]
): ClientDeviceSummary[] {
  const groups = new Map<string, ClientStatusConnection[]>()
  for (const client of clients) {
    const list = groups.get(client.deviceId)
    if (list) list.push(client)
    else groups.set(client.deviceId, [client])
  }
  return [...groups].map(([deviceId, connections]) => {
    const alias = connections.find((entry) => entry.deviceAlias?.trim())?.deviceAlias?.trim()
    const label =
      connections.find((entry) => entry.deviceLabel.trim())?.deviceLabel.trim() ?? deviceId
    const transports = new Set(connections.map((entry) => entry.transport))
    return {
      deviceId,
      label: alias || label || deviceId,
      transports: TRANSPORT_ORDER.filter((transport) => transports.has(transport)),
    }
  })
}

function unavailableMessage(reason: Extract<ClientStatusReport, { available: false }>['reason']) {
  if (reason === 'hub_down') {
    return 'The hub is not running. Start it with `clara start` to read live client status.'
  }
  if (reason === 'unsupported') {
    return 'The running hub does not expose live client status (an older hub without the bridge).'
  }
  return 'The hub client status bridge could not be read or returned invalid data.'
}

function connectedDuration(connectedAt: string, nowMs: number): string {
  const started = Date.parse(connectedAt)
  if (!Number.isFinite(started)) return '-'
  return formatDuration(Math.max(0, nowMs - started))
}

function breakdown(
  items: readonly (string | undefined)[],
  order: readonly string[],
  missingLabel?: string
): string {
  const counts = new Map<string, number>()
  for (const item of items) {
    const key = item ?? missingLabel
    if (key === undefined) continue
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const entries = order.filter((key) => counts.has(key)).map((key) => `${key} ${counts.get(key)}`)
  return entries.length > 0 ? entries.join(', ') : 'none'
}

function clientColumns(withTraffic: boolean, nowMs: number): Column<ClientStatusConnection>[] {
  const columns: Column<ClientStatusConnection>[] = [
    { header: 'CLIENT', value: (client) => bold(clientDisplayName(client)) },
    { header: 'CONNECTION', value: (client) => shortConnectionId(client.sid) },
    { header: 'TRANSPORT', value: (client) => client.transport },
    { header: 'CLASS', value: (client) => compactDeviceClass(client.deviceClass) },
    { header: 'CONNECTED', value: (client) => connectedDuration(client.connectedAt, nowMs) },
    { header: 'IDLE', value: (client) => formatDuration(client.idleMs) },
    { header: 'IN FLIGHT', value: (client) => String(client.requests), align: 'right' },
  ]
  if (!withTraffic) return columns
  columns.push(
    {
      header: 'REQUESTS',
      value: (client) => (client.requestsTotal === undefined ? '-' : String(client.requestsTotal)),
      align: 'right',
    },
    {
      header: 'IN',
      value: (client) => (client.bytesIn === undefined ? '-' : formatBytes(client.bytesIn)),
      align: 'right',
    },
    {
      header: 'OUT',
      value: (client) => (client.bytesOut === undefined ? '-' : formatBytes(client.bytesOut)),
      align: 'right',
    }
  )
  return columns
}

function pairingColumns(nowMs: number): Column<ClientStatusPairing>[] {
  return [
    { header: 'CONNECTION', value: (pairing) => shortConnectionId(pairing.sid) },
    { header: 'TRANSPORT', value: (pairing) => pairing.transport },
    { header: 'CLASS', value: (pairing) => compactDeviceClass(pairing.deviceClass) },
    { header: 'CONNECTED', value: (pairing) => connectedDuration(pairing.connectedAt, nowMs) },
    { header: 'IDLE', value: (pairing) => formatDuration(pairing.idleMs) },
  ]
}

/** Detailed report for `clara clients status`. */
export function renderClientsReport(
  report: ClientStatusReport,
  options: { now?: number } = {}
): string {
  if (!report.available) {
    return [
      `${bold('Clients')} unavailable (${report.reason})`,
      unavailableMessage(report.reason),
    ].join('\n')
  }

  const nowMs = options.now ?? Date.now()
  const withTraffic = report.traffic === 'available'
  const active = report.clients.length
  const lines = [
    `${bold('Clients')} ${report.connectedDevices}/${report.pairedDevices} connected · ${active} active ${
      active === 1 ? 'connection' : 'connections'
    }`,
    `Pairing attempts: ${report.pairing.length}`,
    '',
    `Transport: ${breakdown(
      report.clients.map((client) => client.transport),
      TRANSPORT_ORDER
    )}`,
    `Class: ${breakdown(
      report.clients.map((client) => client.deviceClass),
      CLASS_ORDER,
      'unknown'
    )}`,
    '',
  ]

  if (report.clients.length === 0) {
    lines.push('No paired clients are connected.')
  } else {
    lines.push(renderTable(report.clients, clientColumns(withTraffic, nowMs)))
  }
  if (!withTraffic) {
    lines.push('', 'Traffic counters are off; total requests and traffic columns are omitted.')
  }

  lines.push('', `${bold('PAIRING ATTEMPTS')} (${report.pairing.length})`)
  if (report.pairing.length === 0) {
    lines.push(dim('  none'))
  } else {
    lines.push(renderTable(report.pairing, pairingColumns(nowMs)))
  }
  return lines.join('\n')
}
