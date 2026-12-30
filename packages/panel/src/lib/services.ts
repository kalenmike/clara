import type {
  ClaraServiceAction,
  ClaraServiceLogsResponse,
  ClaraServiceSnapshot,
  ClaraServicesResponse,
} from '@clara/api-contract'
import { getPanelHubClient } from './hub-api.ts'

export type ServiceName = ClaraServiceSnapshot['name']
export type ManagedServiceName = Exclude<ServiceName, 'hub'>

const SERVICE_ORDER: readonly ServiceName[] = ['hub', 'engine', 'lab', 'panel', 'web', 'voice']

type ServiceTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

/** The fixed service order, with the hub row always sourced from `hub`. */
export function serviceRows(response: ClaraServicesResponse): ClaraServiceSnapshot[] {
  const byName = new Map(response.services.map((service) => [service.name, service]))
  byName.set('hub', response.hub)
  const ordered = SERVICE_ORDER.map((name) => byName.get(name)).filter(
    (service): service is ClaraServiceSnapshot => service !== undefined
  )
  const extras = response.services.filter(
    (service) => !SERVICE_ORDER.includes(service.name) && service.name !== 'hub'
  )
  return [...ordered, ...extras]
}

export function serviceLabel(name: ServiceName): string {
  switch (name) {
    case 'hub':
      return 'Hub'
    case 'engine':
      return 'Engine'
    case 'lab':
      return 'Lab'
    case 'panel':
      return 'Panel'
    case 'web':
      return 'Web'
    case 'voice':
      return 'Voice'
  }
}

export function serviceStateLabel(state: ClaraServiceSnapshot['state']): string {
  switch (state) {
    case 'running':
      return 'Running'
    case 'starting':
      return 'Starting'
    case 'stopped':
      return 'Stopped'
    case 'degraded':
      return 'Degraded'
    case 'failed':
      return 'Failed'
  }
}

export function serviceStateTone(state: ClaraServiceSnapshot['state']): ServiceTone {
  switch (state) {
    case 'running':
      return 'success'
    case 'starting':
      return 'info'
    case 'degraded':
      return 'warning'
    case 'failed':
      return 'danger'
    case 'stopped':
      return 'neutral'
  }
}

/** The saved on/off choice disagrees with a settled state. */
export function serviceDesiredMismatch(
  service: Pick<ClaraServiceSnapshot, 'desired' | 'state'>
): boolean {
  if (service.state === 'stopped') return service.desired
  return service.state === 'running' && !service.desired
}

/** The actions that can change a service from its current state. */
export function serviceActions(state: ClaraServiceSnapshot['state']): ClaraServiceAction[] {
  if (state === 'stopped') return ['start']
  if (state === 'running') return ['stop', 'restart']
  return ['start', 'stop', 'restart']
}

/** Only HTTP browser surfaces get an Open link. */
export function serviceOpenUrl(service: ClaraServiceSnapshot): string | undefined {
  if (service.name !== 'panel' && service.name !== 'lab' && service.name !== 'web') return undefined
  if (service.state === 'stopped') return undefined
  if (!service.url.startsWith('http://') && !service.url.startsWith('https://')) return undefined
  return service.url
}

export function serviceProtocolLabel(service: ClaraServiceSnapshot): string {
  const protocol =
    service.protocol !== undefined ? `protocol ${service.protocol}` : 'protocol unknown'
  if (service.expectedProtocol === undefined || service.expectedProtocol === service.protocol) {
    return protocol
  }
  return `${protocol} · expected ${service.expectedProtocol}`
}

export function serviceVersionLabel(service: ClaraServiceSnapshot): string {
  const current = service.actualVersion ?? service.version
  const expected = service.expectedVersion
  if (!current) return expected ? `version unknown · expected v${expected}` : 'version unknown'
  if (expected && service.drift) return `v${current} · expected v${expected}`
  return `v${current}`
}

export async function fetchServices(
  options: { signal?: AbortSignal } = {}
): Promise<ClaraServicesResponse> {
  return getPanelHubClient().services.list(options.signal ? { signal: options.signal } : undefined)
}

export async function runServiceAction(
  name: ManagedServiceName,
  action: ClaraServiceAction
): Promise<ClaraServicesResponse> {
  return getPanelHubClient().services.action({ name, action })
}

export async function fetchServiceLogs(
  name: ServiceName,
  tail = 200
): Promise<ClaraServiceLogsResponse> {
  return getPanelHubClient().services.logs({ name, tail })
}
