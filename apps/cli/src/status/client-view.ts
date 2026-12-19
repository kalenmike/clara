import type {
  ClientStatusConnection,
  ClientStatusDeviceState,
  ClientStatusPairing,
  ClientStatusReport,
  DeviceClass,
  PanelConnectionTransport,
} from '@clara/shared-types'
import { bold, dim, green, red, yellow } from '../ui/color.ts'
import { formatBytes, formatDuration } from '../ui/index.ts'
import { symbols } from '../ui/symbols.ts'
import { renderTable, type Column } from '../ui/table.ts'

const TRANSPORT_ORDER: readonly PanelConnectionTransport[] = ['local', 'relay', 'forward']
const CLASS_ORDER: readonly string[] = ['desktop', 'mobile', 'unknown']
const STATE_ORDER: Record<ClientStatusDeviceState, number> = {
  online: 0,
  offline: 1,
  forgotten: 2,
}

export type ClientDeviceSummary = {
  deviceId: string
  label: string
  transports: PanelConnectionTransport[]
}

type ClientDetailRow = {
  state: ClientStatusDeviceState
  deviceId: string
  deviceLabel: string
  deviceAlias?: string
  deviceClass?: DeviceClass
  sid?: string
  transport?: PanelConnectionTransport
  connectedAt?: string
  idleMs?: number
  lastSeenAt?: string
  requests?: number
  requestsTotal?: number
  bytesIn?: number
  bytesOut?: number
}

function detailDisplayName(row: ClientDetailRow): string {
  const alias = row.deviceAlias?.trim()
  if (alias) return alias
  const label = row.deviceLabel.trim()
  return label || row.deviceId
}

function compactDeviceClass(value: DeviceClass | undefined): string {
  return value ?? '-'
}

function shortConnectionId(sid: string): string {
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

function durationSince(iso: string | undefined, nowMs: number): string {
  if (!iso) return '-'
  const started = Date.parse(iso)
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

function stateCell(state: ClientStatusDeviceState): string {
  if (state === 'online') return `${green(symbols.dot)} ${green('online')}`
  if (state === 'offline') return `${red(symbols.dot)} ${red('offline')}`
  return `${dim(symbols.idle)} ${dim('forgotten')}`
}

function transportCell(row: ClientDetailRow): string {
  if (!row.transport) return dim('-')
  const label = `${symbols.dot} ${row.transport}`
  if (row.state === 'online') return green(label)
  if (row.state === 'offline') return red(label)
  return dim(label)
}

function clientDetailRows(
  report: Extract<ClientStatusReport, { available: true }>
): ClientDetailRow[] {
  const devices = new Map(report.devices.map((device) => [device.id, device]))
  const connectedDeviceIds = new Set<string>()
  const rows: ClientDetailRow[] = []

  for (const client of report.clients) {
    connectedDeviceIds.add(client.deviceId)
    const device = devices.get(client.deviceId)
    rows.push({
      state: 'online',
      deviceId: client.deviceId,
      deviceLabel: client.deviceLabel,
      ...((client.deviceAlias ?? device?.alias)
        ? { deviceAlias: client.deviceAlias ?? device?.alias }
        : {}),
      ...((client.deviceClass ?? device?.deviceClass)
        ? { deviceClass: client.deviceClass ?? device?.deviceClass }
        : {}),
      sid: client.sid,
      transport: client.transport,
      connectedAt: client.connectedAt,
      idleMs: client.idleMs,
      lastSeenAt: client.lastSeenAt,
      requests: client.requests,
      ...(client.requestsTotal !== undefined ? { requestsTotal: client.requestsTotal } : {}),
      ...(client.bytesIn !== undefined ? { bytesIn: client.bytesIn } : {}),
      ...(client.bytesOut !== undefined ? { bytesOut: client.bytesOut } : {}),
    })
  }

  for (const device of report.devices) {
    if (connectedDeviceIds.has(device.id)) continue
    rows.push({
      state: device.state === 'forgotten' ? 'forgotten' : 'offline',
      deviceId: device.id,
      deviceLabel: device.label,
      ...(device.alias ? { deviceAlias: device.alias } : {}),
      ...(device.deviceClass ? { deviceClass: device.deviceClass } : {}),
      ...(device.lastTransport ? { transport: device.lastTransport } : {}),
      ...(device.lastSeenAt ? { lastSeenAt: device.lastSeenAt } : {}),
    })
  }

  return rows.sort(
    (left, right) =>
      STATE_ORDER[left.state] - STATE_ORDER[right.state] ||
      detailDisplayName(left).localeCompare(detailDisplayName(right)) ||
      left.deviceId.localeCompare(right.deviceId) ||
      (left.connectedAt ?? '').localeCompare(right.connectedAt ?? '') ||
      (left.sid ?? '').localeCompare(right.sid ?? '')
  )
}

function lastSeenCell(row: ClientDetailRow, nowMs: number): string {
  if (row.state === 'online') {
    return row.idleMs === undefined ? '-' : formatDuration(row.idleMs)
  }
  return durationSince(row.lastSeenAt, nowMs)
}

function clientColumns(withTraffic: boolean, nowMs: number): Column<ClientDetailRow>[] {
  const columns: Column<ClientDetailRow>[] = [
    { header: 'CLIENT', value: (client) => bold(detailDisplayName(client)) },
    { header: 'STATE', value: (client) => stateCell(client.state) },
    { header: 'TRANSPORT', value: (client) => transportCell(client) },
    { header: 'CLASS', value: (client) => compactDeviceClass(client.deviceClass) },
    {
      header: 'CONNECTION',
      value: (client) => (client.sid ? shortConnectionId(client.sid) : '-'),
    },
    {
      header: 'CONNECTED',
      value: (client) => durationSince(client.connectedAt, nowMs),
    },
    { header: 'LAST SEEN', value: (client) => lastSeenCell(client, nowMs) },
    {
      header: 'IN FLIGHT',
      value: (client) => (client.requests === undefined ? '-' : String(client.requests)),
      align: 'right',
    },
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
    {
      header: 'TRANSPORT',
      value: (pairing) => yellow(`${symbols.dot} ${pairing.transport}`),
    },
    { header: 'CLASS', value: (pairing) => compactDeviceClass(pairing.deviceClass) },
    {
      header: 'CONNECTED',
      value: (pairing) => durationSince(pairing.connectedAt, nowMs),
    },
    { header: 'LAST SEEN', value: (pairing) => formatDuration(pairing.idleMs) },
  ]
}

/** Detailed report for `clara clients status`, including offline and forgotten devices. */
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
  const rows = clientDetailRows(report)
  const active = report.clients.length
  const countState = (state: ClientStatusDeviceState): number =>
    report.devices.filter((device) => device.state === state).length
  const offline = countState('offline')
  const forgotten = countState('forgotten')
  const lines = [
    `${bold('Clients')} ${report.connectedDevices}/${report.pairedDevices} connected · ${active} active ${
      active === 1 ? 'connection' : 'connections'
    } · ${offline} offline · ${forgotten} forgotten`,
    `Pairing attempts: ${report.pairing.length}`,
    '',
    `State: ${breakdown(
      rows.map((row) => row.state),
      ['online', 'offline', 'forgotten']
    )}`,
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

  if (rows.length === 0) {
    lines.push('No paired clients are registered.')
  } else {
    lines.push(renderTable(rows, clientColumns(withTraffic, nowMs)))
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
