import { bold, dim, green, red, yellow } from '../ui/color.ts'
import { formatDuration } from '../ui/index.ts'
import { symbols } from '../ui/symbols.ts'
import { connectedClientDevices } from './client-view.ts'
import { serviceEndpoint } from './details.ts'
import { adapterLifecycleCell } from './lifecycle-view.ts'
import type { StatusSnapshot } from './snapshot.ts'

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')

/** Visible display width: strip ANSI styling and measure plain characters. */
export function displayWidth(text: string): number {
  return text.replace(ANSI, '').replace(/\t/g, ' ').length
}

function padDisplay(text: string, width: number, align: 'left' | 'right' = 'left'): string {
  const safe = text.replace(/\t/g, ' ')
  const missing = Math.max(0, width - displayWidth(safe))
  return align === 'right' ? `${' '.repeat(missing)}${safe}` : `${safe}${' '.repeat(missing)}`
}

type SummaryRow = { label: string; value: string }

function serviceRows(snapshot: StatusSnapshot): SummaryRow[] {
  const order = ['engine', 'lab', 'panel', 'web'] as const
  return order.flatMap((name) => {
    const service = snapshot.services.find((entry) => entry.name === name)
    if (!service || !service.reachable) return []
    return [
      {
        label: service.name,
        value: `${green(symbols.dot)} ${green(serviceEndpoint(service))}`,
      },
    ]
  })
}

function deviceRows(snapshot: StatusSnapshot): SummaryRow[] {
  return snapshot.devices
    .filter((device) => device.connected)
    .map((device) => ({
      label: device.device,
      value: `${green(symbols.dot)} ${green(device.runtime)}`,
    }))
}

function adapterRows(snapshot: StatusSnapshot): SummaryRow[] {
  return snapshot.adapters
    .filter((adapter) =>
      adapter.lifecycle ? adapter.lifecycle.state !== 'offline' : adapter.running
    )
    .map((adapter) => ({
      label: adapter.kind,
      value: adapter.lifecycle
        ? `${adapterLifecycleCell(adapter.lifecycle)} ${adapter.device}`
        : `${green(symbols.dot)} ${green(adapter.device)}`,
    }))
}

function clientRows(snapshot: StatusSnapshot): SummaryRow[] {
  if (!snapshot.clients.available) return []
  return connectedClientDevices(snapshot.clients.clients).map((device) => ({
    label: device.label,
    value: `${green(symbols.dot)} ${green(device.transports.join(', '))}`,
  }))
}

function driftValue(count: number): string {
  if (count === 0) return '(none)'
  return yellow(String(count))
}

function renderSection(
  title: string,
  count: string,
  label: string,
  rows: readonly SummaryRow[],
  labelWidth: number
): string[] {
  const lines = [`${bold(title)} ${count} ${label}`]
  for (const row of rows) {
    lines.push(`  ${padDisplay(bold(row.label), labelWidth)}  ${row.value}`)
  }
  return lines
}

/**
 * Compact `clara status` overview. Only currently up resources are rendered,
 * with counts and drift computed from the full snapshot.
 */
export function renderStatusOverview(snapshot: StatusSnapshot): string {
  const hub = snapshot.hub
  const hubUp = hub.reachable
  const uptime =
    hubUp && hub.uptimeMs !== undefined && hub.uptimeMs > 0
      ? ` ${formatDuration(hub.uptimeMs)}`
      : ''
  const hubState = hubUp ? green(`up${uptime}`) : red('down')
  const head = `${bold(`Clara ${snapshot.version}`)} · hub host · ${hubState}`
  const summary = snapshot.summary
  const services = serviceRows(snapshot)
  const clients = clientRows(snapshot)
  const devices = deviceRows(snapshot)
  const adapters = adapterRows(snapshot)
  const labelWidth = Math.max(
    0,
    ...[...services, ...clients, ...devices, ...adapters].map((row) => displayWidth(row.label))
  )
  const clientsSection = snapshot.clients.available
    ? renderSection(
        'CLIENTS',
        `${snapshot.clients.connectedDevices}/${snapshot.clients.pairedDevices}`,
        'connected',
        clients,
        labelWidth
      )
    : [`${bold('CLIENTS')} ${dim('unavailable')}`]

  const sections = [
    renderSection(
      'SERVICES',
      `${summary.services.running}/${summary.services.total}`,
      'running',
      services,
      labelWidth
    ),
    clientsSection,
    renderSection(
      'DEVICES',
      `${summary.devices.connected}/${summary.devices.total}`,
      'connected',
      devices,
      labelWidth
    ),
    renderSection(
      'ADAPTERS',
      `${summary.adapters.running}/${summary.adapters.total}`,
      'running',
      adapters,
      labelWidth
    ),
  ]
  const drift = `Drift: services ${driftValue(summary.drift.services)} · devices ${driftValue(
    summary.drift.devices
  )} · adapters ${driftValue(summary.drift.adapters)}`
  return [head, '', ...sections.flatMap((lines) => [...lines, '']), drift].join('\n')
}
