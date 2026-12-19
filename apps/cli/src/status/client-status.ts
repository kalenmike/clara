import {
  CLIENT_STATUS_SCHEMA_VERSION,
  type ClientStatusConnection,
  type ClientStatusDevice,
  type ClientStatusDeviceState,
  type ClientStatusPairing,
  type ClientStatusReport,
  type ClientStatusSnapshot,
  type ClientStatusUnavailableReason,
  type DeviceClass,
  type PanelConnectionTransport,
} from '@clara/shared-types'
import {
  CLIENT_STATUS_TOKEN_HEADER,
  clientStatusFile,
  isRuntimeLive,
  liveClientStatusHandoff,
  readRuntimeState,
  runtimeFile,
} from '@clara/runtime-state'

const CLIENT_STATUS_TIMEOUT_MS = 1_200
const TRANSPORTS = new Set<PanelConnectionTransport>(['local', 'relay', 'forward'])
const DEVICE_CLASSES = new Set<DeviceClass>(['desktop', 'mobile'])
const DEVICE_STATES = new Set<ClientStatusDeviceState>(['online', 'offline', 'forgotten'])

export type FetchClientStatusOptions = {
  env?: NodeJS.ProcessEnv
  /** Explicit hub liveness for callers that already know it, or tests. */
  hubReachable?: boolean
  fetchImpl?: typeof fetch
  timeoutMs?: number
  now?: number
}

export function unavailableClientStatusReport(
  reason: ClientStatusUnavailableReason,
  generatedAt = new Date().toISOString()
): ClientStatusReport {
  return {
    schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
    generatedAt,
    available: false,
    reason,
  }
}

/**
 * Read the hub's loopback client status bridge once. The bridge is private
 * and short-lived, so failures are surfaced as a reason instead of retried or
 * hidden behind database-derived counts.
 */
export async function fetchClientStatusReport(
  options: FetchClientStatusOptions = {}
): Promise<ClientStatusReport> {
  const env = options.env ?? process.env
  const generatedAt = () => new Date(options.now ?? Date.now()).toISOString()

  if (options.hubReachable === false)
    return unavailableClientStatusReport('hub_down', generatedAt())
  if (options.hubReachable !== true) {
    const runtime = readRuntimeState(runtimeFile(env))
    if (!isRuntimeLive(runtime)) return unavailableClientStatusReport('hub_down', generatedAt())
  }

  const handoff = liveClientStatusHandoff(clientStatusFile(env))
  if (!handoff) return unavailableClientStatusReport('unsupported', generatedAt())

  const baseUrl = handoff.url.replace(/\/$/, '')
  try {
    const response = await (options.fetchImpl ?? fetch)(`${baseUrl}/v1/clients`, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        [CLIENT_STATUS_TOKEN_HEADER]: handoff.token,
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? CLIENT_STATUS_TIMEOUT_MS),
    })
    if (!response.ok) return unavailableClientStatusReport('unreachable', generatedAt())
    const snapshot = parseClientStatusSnapshot(await response.json())
    if (!snapshot) return unavailableClientStatusReport('unreachable', generatedAt())
    return toClientStatusReport(snapshot)
  } catch {
    return unavailableClientStatusReport('unreachable', generatedAt())
  }
}

function toClientStatusReport(snapshot: ClientStatusSnapshot): ClientStatusReport {
  return {
    schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
    generatedAt: snapshot.generatedAt,
    available: true,
    pairedDevices: snapshot.activePairedDevices,
    connectedDevices: snapshot.connectedPairedDevices,
    traffic: snapshot.traffic,
    clients: snapshot.clients,
    devices: snapshot.devices,
    pairing: snapshot.pairing,
  }
}

/** Validate the bridge payload before trusting any counts or live rows. */
export function parseClientStatusSnapshot(value: unknown): ClientStatusSnapshot | undefined {
  if (!isRecord(value)) return undefined
  if (value.schemaVersion !== CLIENT_STATUS_SCHEMA_VERSION) return undefined

  const generatedAt = nonEmptyString(value.generatedAt)
  if (!generatedAt) return undefined
  const activePairedDevices = nonNegativeInteger(value.activePairedDevices)
  if (activePairedDevices === undefined) return undefined
  const connectedPairedDevices = nonNegativeInteger(value.connectedPairedDevices)
  if (connectedPairedDevices === undefined) return undefined
  if (value.traffic !== 'available' && value.traffic !== 'unavailable') return undefined
  if (!Array.isArray(value.clients) || !Array.isArray(value.pairing)) return undefined
  if (!Array.isArray(value.devices)) return undefined

  const clients: ClientStatusConnection[] = []
  for (const entry of value.clients) {
    const parsed = parseClientConnection(entry)
    if (!parsed) return undefined
    clients.push(parsed)
  }
  const pairing: ClientStatusPairing[] = []
  for (const entry of value.pairing) {
    const parsed = parseClientPairing(entry)
    if (!parsed) return undefined
    pairing.push(parsed)
  }
  const devices: ClientStatusDevice[] = []
  for (const entry of value.devices) {
    const parsed = parseClientDevice(entry)
    if (!parsed) return undefined
    devices.push(parsed)
  }

  return {
    schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
    generatedAt,
    activePairedDevices,
    connectedPairedDevices,
    traffic: value.traffic,
    clients,
    devices,
    pairing,
  }
}

function parseClientDevice(value: unknown): ClientStatusDevice | undefined {
  if (!isRecord(value)) return undefined
  const id = nonEmptyString(value.id)
  const label = nonEmptyString(value.label)
  const state =
    typeof value.state === 'string' && DEVICE_STATES.has(value.state as ClientStatusDeviceState)
      ? (value.state as ClientStatusDeviceState)
      : undefined
  if (!id || !label || !state) return undefined
  const alias = optionalString(value, 'alias')
  if (alias === undefined && value.alias !== undefined) return undefined
  const deviceClass = parseOptionalDeviceClass(value)
  if (deviceClass === undefined && value.deviceClass !== undefined) return undefined
  const lastTransport = parseOptionalTransport(value)
  if (lastTransport === undefined && value.lastTransport !== undefined) return undefined
  const lastSeenAt = optionalString(value, 'lastSeenAt')
  if (lastSeenAt === undefined && value.lastSeenAt !== undefined) return undefined

  return {
    id,
    label,
    ...(alias !== undefined ? { alias } : {}),
    ...(deviceClass !== undefined ? { deviceClass } : {}),
    ...(lastTransport !== undefined ? { lastTransport } : {}),
    ...(lastSeenAt !== undefined ? { lastSeenAt } : {}),
    state,
  }
}

function parseClientConnection(value: unknown): ClientStatusConnection | undefined {
  if (!isRecord(value)) return undefined
  const sid = nonEmptyString(value.sid)
  const deviceId = nonEmptyString(value.deviceId)
  if (!sid || !deviceId || typeof value.deviceLabel !== 'string') return undefined
  const transport = parseTransport(value.transport)
  if (!transport) return undefined
  const connectedAt = nonEmptyString(value.connectedAt)
  const lastSeenAt = nonEmptyString(value.lastSeenAt)
  if (!connectedAt || !lastSeenAt) return undefined
  const idleMs = nonNegativeNumber(value.idleMs)
  const requests = nonNegativeInteger(value.requests)
  if (idleMs === undefined || requests === undefined || typeof value.holdPhone !== 'boolean') {
    return undefined
  }

  const deviceAlias = optionalString(value, 'deviceAlias')
  if (deviceAlias === undefined && value.deviceAlias !== undefined) return undefined
  const deviceClass = parseOptionalDeviceClass(value)
  if (deviceClass === undefined && value.deviceClass !== undefined) return undefined
  const requestsTotal = optionalNonNegativeInteger(value, 'requestsTotal')
  if (requestsTotal === undefined && value.requestsTotal !== undefined) return undefined
  const bytesIn = optionalNonNegativeInteger(value, 'bytesIn')
  if (bytesIn === undefined && value.bytesIn !== undefined) return undefined
  const bytesOut = optionalNonNegativeInteger(value, 'bytesOut')
  if (bytesOut === undefined && value.bytesOut !== undefined) return undefined

  return {
    sid,
    deviceId,
    deviceLabel: value.deviceLabel,
    ...(deviceAlias !== undefined ? { deviceAlias } : {}),
    ...(deviceClass !== undefined ? { deviceClass } : {}),
    transport,
    connectedAt,
    lastSeenAt,
    idleMs,
    requests,
    ...(requestsTotal !== undefined ? { requestsTotal } : {}),
    ...(bytesIn !== undefined ? { bytesIn } : {}),
    ...(bytesOut !== undefined ? { bytesOut } : {}),
    holdPhone: value.holdPhone,
  }
}

function parseClientPairing(value: unknown): ClientStatusPairing | undefined {
  if (!isRecord(value)) return undefined
  const sid = nonEmptyString(value.sid)
  if (!sid) return undefined
  const transport = parseTransport(value.transport)
  if (!transport) return undefined
  const connectedAt = nonEmptyString(value.connectedAt)
  const lastSeenAt = nonEmptyString(value.lastSeenAt)
  if (!connectedAt || !lastSeenAt) return undefined
  const idleMs = nonNegativeNumber(value.idleMs)
  if (idleMs === undefined || typeof value.holdPhone !== 'boolean') return undefined
  const deviceClass = parseOptionalDeviceClass(value)
  if (deviceClass === undefined && value.deviceClass !== undefined) return undefined

  return {
    sid,
    ...(deviceClass !== undefined ? { deviceClass } : {}),
    transport,
    connectedAt,
    lastSeenAt,
    idleMs,
    holdPhone: value.holdPhone,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined
}

function optionalString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' ? value : undefined
}

function parseTransport(value: unknown): PanelConnectionTransport | undefined {
  return typeof value === 'string' && TRANSPORTS.has(value as PanelConnectionTransport)
    ? (value as PanelConnectionTransport)
    : undefined
}

function parseOptionalTransport(
  value: Record<string, unknown>
): PanelConnectionTransport | undefined {
  return parseTransport(value.lastTransport)
}

function parseOptionalDeviceClass(value: Record<string, unknown>): DeviceClass | undefined {
  const entry = value.deviceClass
  return typeof entry === 'string' && DEVICE_CLASSES.has(entry as DeviceClass)
    ? (entry as DeviceClass)
    : undefined
}

function nonNegativeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function nonNegativeInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined
}

function optionalNonNegativeInteger(
  record: Record<string, unknown>,
  key: string
): number | undefined {
  const value = record[key]
  if (value === undefined) return undefined
  return nonNegativeInteger(value)
}
