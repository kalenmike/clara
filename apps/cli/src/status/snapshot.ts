import type { ClientStatusReport, PanelHarnessLifecycle } from '@clara/shared-types'
import type { DeviceLock, ManagedRunner, RunnerConsumer } from '@clara/runner'
import type { AdapterHubLink } from '../adapters/hubs.ts'
import type { OptionalServiceName } from '../lifecycle/composition.ts'
import type { ServiceName } from '../ports.ts'
import type { RunnerStateKind } from '../service/status-view.ts'
import type { EngineRunnerReport } from '../state/runner.ts'
import type { HubRunnerControl } from '../runner/hub-control.ts'
import type { ClaraRole } from '../state/role.ts'
import { unavailableClientStatusReport } from './client-status.ts'
import type { CliPairedAdapterStatus } from './paired-adapter.ts'

export const STATUS_SCHEMA_VERSION = 1 as const

const OPTIONAL_SERVICE_NAMES: readonly OptionalServiceName[] = ['engine', 'lab', 'panel', 'web']

type ServiceState = 'running' | 'starting' | 'stopped' | 'degraded' | 'failed'
type AdapterState = 'running' | 'stopped' | 'unknown'

export type VersionComparison = {
  /** Last known actual version, for compatibility and human output. */
  version?: string
  actualVersion?: string
  expectedVersion?: string
  drift: boolean
}

export type ServiceSnapshot = VersionComparison & {
  name: ServiceName
  desired: boolean
  observed: ServiceState
  state: ServiceState
  reachable: boolean
  url: string
  port: number
  pid: number | null
  uptimeMs?: number
  restarts: number
  managed: boolean
  protocol?: number
  expectedProtocol?: number
  bindHost?: string
  wildcardBind?: boolean
}

export type DeviceSnapshot = VersionComparison & {
  key: string
  device: string
  runtime: string
  runner?: RunnerStateKind
  connected: boolean
  observed: 'connected' | 'disconnected'
  workspaces?: number
  platform?: string
  pid?: number
  uptimeMs?: number
}

export type AdapterSnapshot = VersionComparison & {
  key: string
  kind: string
  device: string
  runtime: string
  state: AdapterState
  running: boolean
  observed: AdapterState
  desired: boolean
  platform: string
  pid?: number
  uptimeMs?: number
  protocolVersion?: number
  outdated: boolean
  lifecycle?: PanelHarnessLifecycle
}

type StatusSummary = {
  hub: { state: ServiceState; running: boolean }
  services: { running: number; total: number }
  devices: { connected: number; total: number }
  adapters: { running: number; total: number }
  drift: { services: number; devices: number; adapters: number; total: number }
}

type StatusDeviceExtras = {
  managed: ManagedRunner | null
  lock: DeviceLock | null
  disabled: string[]
  log: string
}

export type StatusSnapshot = {
  schemaVersion: typeof STATUS_SCHEMA_VERSION
  generatedAt: string
  version: string
  role: ClaraRole
  hub: ServiceSnapshot
  services: ServiceSnapshot[]
  devices: DeviceSnapshot[]
  adapters: AdapterSnapshot[]
  hubs: AdapterHubLink[]
  pairedAdapters: CliPairedAdapterStatus[]
  clients: ClientStatusReport
  engineRunners: EngineRunnerReport
  consumers: RunnerConsumer[]
  device: StatusDeviceExtras
  runnerControl: HubRunnerControl
  summary: StatusSummary
}

export type ServiceSeed = {
  name: ServiceName
  desired: boolean
  state: ServiceState
  url: string
  port: number
  pid?: number | null
  uptimeMs?: number
  restarts?: number
  managed?: boolean
  protocol?: number
  expectedProtocol?: number
  bindHost?: string
  wildcardBind?: boolean
  version?: string
  actualVersion?: string
  expectedVersion?: string
}

export type DeviceSeed = {
  key: string
  device: string
  runtime: string
  runner?: RunnerStateKind
  connected?: boolean
  adapterOnline?: boolean
  workspaces?: number
  platform?: string
  pid?: number
  uptimeMs?: number
  version?: string
  actualVersion?: string
  expectedVersion?: string
}

export type AdapterSeed = {
  key: string
  kind: string
  device: string
  runtime: string
  state: AdapterState
  running?: boolean
  desired?: boolean
  platform?: string
  pid?: number
  uptimeMs?: number
  protocolVersion?: number
  outdated?: boolean
  lifecycle?: PanelHarnessLifecycle
  version?: string
  actualVersion?: string
  expectedVersion?: string
}

export type StatusSnapshotInput = {
  version: string
  role?: ClaraRole
  generatedAt?: string
  services: readonly ServiceSeed[]
  devices: readonly DeviceSeed[]
  adapters: readonly AdapterSeed[]
  hubs?: readonly AdapterHubLink[]
  pairedAdapters?: readonly CliPairedAdapterStatus[]
  clients?: ClientStatusReport
  engineRunners?: EngineRunnerReport
  consumers?: readonly RunnerConsumer[]
  device?: StatusDeviceExtras
  runnerControl?: HubRunnerControl
}

const UNKNOWN_VERSION = new Set(['', '-', 'unknown'])

function normalizedVersion(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const trimmed = value.trim()
  if (UNKNOWN_VERSION.has(trimmed)) return undefined
  return trimmed
}

/**
 * Compare an actual resource version against the version expected for it.
 * Missing values, placeholders, and a source checkout's 0.0.0 expected build
 * are unknown and never count as drift.
 */
export function compareVersion(
  actual: string | undefined,
  expected: string | undefined
): VersionComparison {
  const actualValue = normalizedVersion(actual)
  const expectedValue = normalizedVersion(expected)
  const comparableExpected = expectedValue === '0.0.0' ? undefined : expectedValue
  const drift =
    actualValue !== undefined &&
    comparableExpected !== undefined &&
    actualValue !== comparableExpected
  return {
    ...(actualValue !== undefined ? { version: actualValue, actualVersion: actualValue } : {}),
    ...(expectedValue !== undefined ? { expectedVersion: expectedValue } : {}),
    drift,
  }
}

function serviceSnapshot(seed: ServiceSeed, commandVersion: string): ServiceSnapshot {
  const version = compareVersion(
    seed.actualVersion ?? seed.version,
    seed.expectedVersion ?? commandVersion
  )
  const state = seed.state
  return {
    name: seed.name,
    desired: seed.desired,
    observed: state,
    state,
    reachable: state === 'running',
    url: seed.url,
    port: seed.port,
    pid: seed.pid ?? null,
    ...(seed.uptimeMs !== undefined ? { uptimeMs: seed.uptimeMs } : {}),
    restarts: seed.restarts ?? 0,
    managed: seed.managed ?? false,
    ...(seed.protocol !== undefined ? { protocol: seed.protocol } : {}),
    ...(seed.expectedProtocol !== undefined ? { expectedProtocol: seed.expectedProtocol } : {}),
    ...(seed.bindHost !== undefined ? { bindHost: seed.bindHost } : {}),
    ...(seed.wildcardBind ? { wildcardBind: true } : {}),
    ...version,
  }
}

function deviceSnapshot(seed: DeviceSeed, commandVersion: string): DeviceSnapshot {
  const version = compareVersion(
    seed.actualVersion ?? seed.version,
    seed.expectedVersion ?? commandVersion
  )
  const connected = seed.connected ?? (seed.runner === 'live' || seed.adapterOnline === true)
  return {
    key: seed.key,
    device: seed.device,
    runtime: seed.runtime,
    ...(seed.runner !== undefined ? { runner: seed.runner } : {}),
    connected,
    observed: connected ? 'connected' : 'disconnected',
    ...(seed.workspaces !== undefined ? { workspaces: seed.workspaces } : {}),
    ...(seed.platform !== undefined ? { platform: seed.platform } : {}),
    ...(seed.pid !== undefined ? { pid: seed.pid } : {}),
    ...(seed.uptimeMs !== undefined ? { uptimeMs: seed.uptimeMs } : {}),
    ...version,
  }
}

function adapterSnapshot(seed: AdapterSeed): AdapterSnapshot {
  // Adapter expectations are their installed/desired package version, never
  // the command version. An adapter with no known expectation is not drift.
  const version = compareVersion(seed.actualVersion ?? seed.version, seed.expectedVersion)
  const running = seed.running ?? seed.state === 'running'
  return {
    key: seed.key,
    kind: seed.kind,
    device: seed.device,
    runtime: seed.runtime,
    state: seed.state,
    running,
    observed: seed.state,
    desired: seed.desired ?? false,
    platform: seed.platform ?? '-',
    ...(seed.pid !== undefined ? { pid: seed.pid } : {}),
    ...(seed.uptimeMs !== undefined ? { uptimeMs: seed.uptimeMs } : {}),
    ...(seed.protocolVersion !== undefined ? { protocolVersion: seed.protocolVersion } : {}),
    outdated: seed.outdated ?? false,
    ...(seed.lifecycle ? { lifecycle: seed.lifecycle } : {}),
    ...version,
  }
}

function optionalServiceCount(services: readonly ServiceSnapshot[]): number {
  const known = new Set<string>(OPTIONAL_SERVICE_NAMES)
  const present = new Set(
    services.filter((service) => known.has(service.name)).map((service) => service.name)
  )
  return Math.max(OPTIONAL_SERVICE_NAMES.length, present.size)
}

/** Count full resource rows, independent of which rows an overview renders. */
export function summarizeStatus(
  snapshot: Pick<StatusSnapshot, 'hub' | 'services' | 'devices' | 'adapters'>
): StatusSummary {
  const servicesDrift = snapshot.services.filter((service) => service.drift).length
  const devicesDrift = snapshot.devices.filter((device) => device.drift).length
  const adaptersDrift = snapshot.adapters.filter((adapter) => adapter.drift).length
  return {
    hub: { state: snapshot.hub.state, running: snapshot.hub.reachable },
    services: {
      running: snapshot.services.filter(
        (service) =>
          service.name !== 'hub' &&
          (OPTIONAL_SERVICE_NAMES as readonly string[]).includes(service.name) &&
          service.reachable
      ).length,
      total: optionalServiceCount(snapshot.services),
    },
    devices: {
      connected: snapshot.devices.filter((device) => device.connected).length,
      total: snapshot.devices.length,
    },
    adapters: {
      running: snapshot.adapters.filter((adapter) => adapter.running).length,
      total: snapshot.adapters.length,
    },
    drift: {
      services: servicesDrift,
      devices: devicesDrift,
      adapters: adaptersDrift,
      total: servicesDrift + devicesDrift + adaptersDrift,
    },
  }
}

function emptyExtras(): {
  hubs: AdapterHubLink[]
  pairedAdapters: CliPairedAdapterStatus[]
  engineRunners: EngineRunnerReport
  consumers: RunnerConsumer[]
  device: StatusDeviceExtras
  runnerControl: HubRunnerControl
} {
  return {
    hubs: [],
    pairedAdapters: [],
    engineRunners: { url: '', reachable: false, runners: [] },
    consumers: [],
    device: {
      managed: null,
      lock: null,
      disabled: [],
      log: '',
    },
    runnerControl: { enabled: false, workspaces: [] },
  }
}

/** Build the canonical expected/actual and summary snapshot from collected rows. */
export function buildStatusSnapshot(input: StatusSnapshotInput): StatusSnapshot {
  const services = input.services.map((seed) => serviceSnapshot(seed, input.version))
  const hub = services.find((service) => service.name === 'hub')
  if (!hub) throw new Error('status snapshot requires a hub service row')
  const devices = input.devices.map((seed) => deviceSnapshot(seed, input.version))
  const adapters = input.adapters.map((seed) => adapterSnapshot(seed))
  const extras = emptyExtras()
  const generatedAt = input.generatedAt ?? new Date().toISOString()
  const clients =
    input.clients ??
    unavailableClientStatusReport(hub.reachable ? 'unsupported' : 'hub_down', generatedAt)
  const base = {
    schemaVersion: STATUS_SCHEMA_VERSION,
    generatedAt,
    version: input.version,
    role: input.role ?? 'hub',
    hub,
    services,
    devices,
    adapters,
    hubs: input.hubs ? [...input.hubs] : extras.hubs,
    pairedAdapters: input.pairedAdapters ? [...input.pairedAdapters] : extras.pairedAdapters,
    clients,
    engineRunners: input.engineRunners ?? extras.engineRunners,
    consumers: input.consumers ? [...input.consumers] : extras.consumers,
    device: input.device ?? extras.device,
    runnerControl: input.runnerControl ?? extras.runnerControl,
  } satisfies Omit<StatusSnapshot, 'summary'>
  return { ...base, summary: summarizeStatus(base) }
}
