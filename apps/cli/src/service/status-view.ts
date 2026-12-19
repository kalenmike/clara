import { bold, cyan, dim, green, red, yellow } from '../ui/color.ts'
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
export function statusColumns(expected: StatusExpectation): Column<ServiceStatus>[] {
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
  ]
}

/** Shared runner state for the hub service row, or a dash when there is none. */
export function runnerStateCell(state: RunnerStateKind | undefined): string {
  if (state === undefined) return '-'
  if (state === 'live') return `${green(symbols.dot)} ${green('live')}`
  if (state === 'stale') return `${yellow(symbols.dot)} ${yellow('stale')}`
  if (state === 'stopped') return `${red(symbols.dot)} ${red('stopped')}`
  return `${green(symbols.dot)} ${green('running')}`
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

/**
 * One line explaining a `*` on a version. A running stack keeps the build it
 * started with, so a newly installed command can report a different service
 * version until the stack restarts.
 */
export function versionNote(
  services: readonly ServiceStatus[],
  expected: string
): string | undefined {
  if (expected === '0.0.0') return undefined
  const stale = services.some(
    (service) =>
      service.version !== undefined &&
      service.version !== '' &&
      service.version !== '-' &&
      service.version !== expected
  )
  if (!stale) return undefined
  return `${yellow('*')} ${dim('a service is running a different build; run `clara restart` to switch the stack.')}`
}

/** Format a version, marking a value that differs from this command's build. */
export function formatVersion(value: string | undefined, expected: string): string {
  if (value === undefined || value === '' || value === '-') return '-'
  // An unknown command version cannot judge a service; a source checkout
  // without a manifest reports 0.0.0.
  if (expected === '0.0.0') return value
  return value === expected ? value : yellow(`${value}*`)
}

function versionCell(service: ServiceStatus, expected: StatusExpectation): string {
  return formatVersion(service.version, expected.version)
}

function protocolCell(service: ServiceStatus, expected: StatusExpectation): string {
  if (service.protocol === undefined) return '-'
  const value = String(service.protocol)
  return protocolMismatch(service, expected) ? yellow(`${value}*`) : value
}

function protocolMismatch(service: ServiceStatus, expected: StatusExpectation): boolean {
  return service.protocol !== undefined && service.protocol !== expected.protocol
}
