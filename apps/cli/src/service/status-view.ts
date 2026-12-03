import { bold, cyan, dim, green, yellow } from '../ui/color.ts'
import { formatDuration, stateLabel } from '../ui/index.ts'
import { symbols } from '../ui/symbols.ts'
import type { Column } from '../ui/table.ts'
import type { ServiceStatus } from './lifecycle.ts'

export type StatusExpectation = {
  /** Version this command ships as. */
  version: string
  /** Wire protocol this command speaks. */
  protocol: number
}

export type RunnerStateKind = 'live' | 'stale' | 'running' | 'stopped'

/** Columns for the status table; reported values are compared with this command. */
export function statusColumns(
  expected: StatusExpectation,
  sharedRunner?: RunnerStateKind
): Column<ServiceStatus>[] {
  return [
    { header: 'SERVICE', value: (service) => bold(service.name) },
    { header: 'STATE', value: (service) => stateLabel(service.state) },
    { header: 'ENDPOINT', value: (service) => endpointCell(service) },
    { header: 'VERSION', value: (service) => versionCell(service, expected) },
    { header: 'PROTOCOL', value: (service) => protocolCell(service, expected), align: 'right' },
    {
      header: 'PID',
      value: (service) => (service.pid ? String(service.pid) : '-'),
      align: 'right',
    },
    {
      header: 'UPTIME',
      value: (service) => (service.uptimeMs ? formatDuration(service.uptimeMs) : '-'),
      align: 'right',
    },
    {
      header: 'RUNNER',
      value: (service) => (service.name === 'hub' ? runnerStateCell(sharedRunner) : '-'),
    },
  ]
}

/** Shared runner state for the hub service row, or a dash when there is none. */
export function runnerStateCell(state: RunnerStateKind | undefined): string {
  if (state === undefined) return '-'
  if (state === 'live') return `${green(symbols.dot)} ${green('live')}`
  if (state === 'stale') return `${yellow(symbols.dot)} ${yellow('stale')}`
  if (state === 'stopped') return stateLabel('stopped')
  return `${green(symbols.dot)} ${green('running')}`
}

/**
 * One line explaining a `*` marker. A running service reports the version and
 * protocol of the build it actually loaded, which can lag the installed
 * command until the stack restarts.
 */
export function mismatchNote(
  services: readonly ServiceStatus[],
  expected: StatusExpectation
): string | undefined {
  const mismatched = services.some(
    (service) => versionMismatch(service, expected) || protocolMismatch(service, expected)
  )
  if (!mismatched) return undefined
  return `${yellow('*')} ${dim('a running service differs from this command; restart the stack to load the installed build.')}`
}

/**
 * One line explaining a `*` on an endpoint. The service listens on every
 * interface, so the table shows the most obvious dialable address instead of
 * the wildcard or loopback it also accepts.
 */
export function endpointNote(services: readonly ServiceStatus[]): string | undefined {
  if (!services.some((service) => service.wildcardBind)) return undefined
  return `${yellow('*')} ${dim('listening on all interfaces; showing a reachable address.')}`
}

function endpointCell(service: ServiceStatus): string {
  return `${cyan(service.url)}${service.wildcardBind ? yellow('*') : ''}`
}

function versionCell(service: ServiceStatus, expected: StatusExpectation): string {
  if (service.version === undefined) return '-'
  return versionMismatch(service, expected) ? yellow(`${service.version}*`) : service.version
}

function protocolCell(service: ServiceStatus, expected: StatusExpectation): string {
  if (service.protocol === undefined) return '-'
  const value = String(service.protocol)
  return protocolMismatch(service, expected) ? yellow(`${value}*`) : value
}

function versionMismatch(service: ServiceStatus, expected: StatusExpectation): boolean {
  // An unknown command version cannot judge a service; a source checkout
  // without a manifest reports 0.0.0.
  if (expected.version === '0.0.0') return false
  return service.version !== undefined && service.version !== expected.version
}

function protocolMismatch(service: ServiceStatus, expected: StatusExpectation): boolean {
  return service.protocol !== undefined && service.protocol !== expected.protocol
}
