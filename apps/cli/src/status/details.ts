import { bold, cyan, green, red, yellow } from '../ui/color.ts'
import { formatDuration } from '../ui/index.ts'
import { symbols } from '../ui/symbols.ts'
import { renderTable, type Column } from '../ui/table.ts'
import { selectEndpointUrl } from '../service/endpoint.ts'
import { runnerStateCell } from '../service/status-view.ts'
import { adapterLifecycleCell, adapterLifecycleDetailLine } from './lifecycle-view.ts'
import type {
  AdapterSnapshot,
  DeviceSnapshot,
  ServiceSnapshot,
  StatusSnapshot,
} from './snapshot.ts'

/** Prefer wildcard/non-loopback bind addresses over loopback for display. */
export function serviceEndpoint(service: ServiceSnapshot): string {
  return selectEndpointUrl([service.url], service.bindHost) ?? service.url
}

function serviceStateCell(state: ServiceSnapshot['state']): string {
  if (state === 'running') return `${green(symbols.dot)} ${green('running')}`
  if (state === 'starting') return `${yellow(symbols.warn)} ${yellow('starting')}`
  if (state === 'degraded') return `${yellow(symbols.warn)} ${yellow('degraded')}`
  if (state === 'failed') return `${red(symbols.fail)} ${red('failed')}`
  return `${red(symbols.dot)} ${red('stopped')}`
}

function adapterStateCell(adapter: AdapterSnapshot): string {
  if (adapter.lifecycle) return adapterLifecycleCell(adapter.lifecycle)
  if (adapter.state === 'running') return `${green(symbols.dot)} ${green('running')}`
  if (adapter.state === 'stopped') return `${red(symbols.dot)} ${red('stopped')}`
  return `${yellow(symbols.warn)} ${yellow('unknown')}`
}

function connectedCell(connected: boolean): string {
  return connected
    ? `${green(symbols.dot)} ${green('connected')}`
    : `${red(symbols.dot)} ${red('disconnected')}`
}

function versionCell(
  actual: string | undefined,
  expected: string | undefined,
  drift: boolean
): string {
  if (actual === undefined || actual === '' || actual === '-') return '-'
  const comparable =
    expected !== undefined && expected !== '' && expected !== '-' && expected !== '0.0.0'
  return drift && comparable ? yellow(`${actual}*`) : actual
}

function expectedCell(expected: string | undefined): string {
  if (expected === undefined || expected === '') return '-'
  return expected
}

function pidCell(pid: number | null | undefined): string {
  return pid === undefined || pid === null ? '-' : String(pid)
}

function uptimeCell(uptimeMs: number | undefined): string {
  return uptimeMs === undefined ? '-' : formatDuration(uptimeMs)
}

function protocolCell(service: ServiceSnapshot): string {
  if (service.protocol === undefined) return '-'
  const value = String(service.protocol)
  return service.expectedProtocol !== undefined && service.protocol !== service.expectedProtocol
    ? yellow(`${value}*`)
    : value
}

export function serviceDetailColumns(): Column<ServiceSnapshot>[] {
  return [
    { header: 'SERVICE', value: (service) => bold(service.name) },
    { header: 'STATE', value: (service) => serviceStateCell(service.state) },
    {
      header: 'ENDPOINT',
      value: (service) =>
        `${cyan(serviceEndpoint(service))}${service.wildcardBind ? yellow('*') : ''}`,
    },
    {
      header: 'VERSION',
      value: (service) =>
        versionCell(
          service.actualVersion ?? service.version,
          service.expectedVersion,
          service.drift
        ),
    },
    { header: 'EXPECTED', value: (service) => expectedCell(service.expectedVersion) },
    { header: 'PROTOCOL', value: (service) => protocolCell(service), align: 'right' },
    { header: 'PID', value: (service) => pidCell(service.pid), align: 'right' },
    { header: 'UPTIME', value: (service) => uptimeCell(service.uptimeMs), align: 'right' },
  ]
}

export function deviceDetailColumns(): Column<DeviceSnapshot>[] {
  return [
    { header: 'DEVICE', value: (device) => bold(device.device) },
    { header: 'RUNTIME', value: (device) => device.runtime },
    { header: 'CONNECTION', value: (device) => connectedCell(device.connected) },
    { header: 'RUNNER', value: (device) => runnerStateCell(device.runner) },
    {
      header: 'WORKSPACES',
      value: (device) => (device.workspaces === undefined ? '-' : String(device.workspaces)),
      align: 'right',
    },
    {
      header: 'VERSION',
      value: (device) =>
        versionCell(device.actualVersion ?? device.version, device.expectedVersion, device.drift),
    },
    { header: 'EXPECTED', value: (device) => expectedCell(device.expectedVersion) },
    { header: 'PLATFORM', value: (device) => device.platform ?? '-' },
    { header: 'PID', value: (device) => pidCell(device.pid), align: 'right' },
    { header: 'UPTIME', value: (device) => uptimeCell(device.uptimeMs), align: 'right' },
  ]
}

export function adapterDetailColumns(): Column<AdapterSnapshot>[] {
  return [
    { header: 'ADAPTER', value: (adapter) => bold(adapter.kind) },
    { header: 'STATE', value: (adapter) => adapterStateCell(adapter) },
    { header: 'DEVICE', value: (adapter) => adapter.device },
    { header: 'RUNTIME', value: (adapter) => adapter.runtime },
    {
      header: 'VERSION',
      value: (adapter) =>
        versionCell(
          adapter.actualVersion ?? adapter.version,
          adapter.expectedVersion,
          adapter.drift
        ),
    },
    { header: 'EXPECTED', value: (adapter) => expectedCell(adapter.expectedVersion) },
    { header: 'PLATFORM', value: (adapter) => adapter.platform },
    { header: 'PID', value: (adapter) => pidCell(adapter.pid), align: 'right' },
    { header: 'UPTIME', value: (adapter) => uptimeCell(adapter.uptimeMs), align: 'right' },
  ]
}

export function renderServicesDetail(
  snapshot: StatusSnapshot,
  filter?: { names?: readonly string[] }
): string {
  const rows = filter?.names
    ? snapshot.services.filter((service) => filter.names?.includes(service.name))
    : snapshot.services
  return renderTable(rows, serviceDetailColumns())
}

export function renderDevicesDetail(snapshot: StatusSnapshot): string {
  return renderTable(snapshot.devices, deviceDetailColumns())
}

export function renderAdaptersDetail(snapshot: StatusSnapshot): string {
  const table = renderTable(snapshot.adapters, adapterDetailColumns())
  const generatedAtMs = Date.parse(snapshot.generatedAt)
  const nowMs = Number.isFinite(generatedAtMs) ? generatedAtMs : Date.now()
  const details = snapshot.adapters.flatMap((adapter) => {
    if (!adapter.lifecycle) return []
    const line = adapterLifecycleDetailLine(adapter.kind, adapter.lifecycle, nowMs)
    return line ? [`  ${line}`] : []
  })
  return details.length > 0 ? [table, '', ...details].join('\n') : table
}

export function printServicesDetail(snapshot: StatusSnapshot, names?: readonly string[]): void {
  console.log(renderServicesDetail(snapshot, names ? { names } : undefined))
  const rows = names
    ? snapshot.services.filter((service) => names.includes(service.name))
    : snapshot.services
  if (rows.some((service) => service.wildcardBind)) {
    console.log('')
    console.log(`  ${yellow('*')} listening on all interfaces; showing a reachable address.`)
  }
  if (rows.some((service) => service.drift)) {
    console.log('')
    console.log(`  ${yellow('*')} version differs from the expected build.`)
  }
}

export function printDevicesDetail(snapshot: StatusSnapshot): void {
  console.log(renderDevicesDetail(snapshot))
}

export function printAdaptersDetail(snapshot: StatusSnapshot): void {
  console.log(renderAdaptersDetail(snapshot))
}
