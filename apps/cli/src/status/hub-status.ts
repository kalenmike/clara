import type { ClaraClient } from '@clara/api-client'
import {
  CLIENT_STATUS_SCHEMA_VERSION,
  type ClientStatusConnection,
  type ClientStatusDevice,
  type ClientStatusPairing,
  type ClientStatusReport,
} from '@clara/shared-types'
import { normalizeAdapterLifecycle } from './lifecycle-view.ts'
import type { CliPairedAdapterStatus } from './paired-adapter.ts'

type HubStatusPayload = Awaited<ReturnType<ClaraClient['hub']['status']>>
type HubClientInfo = HubStatusPayload['clients'][number]
type HubDeviceInfo = HubStatusPayload['devices'][number]
type HubHarness = HubStatusPayload['harnesses'][number]

/** Hub status fields the CLI reads to replace hub-owned live collections. */
export type HubStatusSnapshot = Pick<
  HubStatusPayload,
  'generatedAt' | 'clients' | 'devices' | 'traffic'
> & {
  harnesses?: HubStatusPayload['harnesses']
}

/**
 * Validate the hub status fields the CLI reads without requiring the sections
 * it ignores. A malformed payload is reported as unavailable, never as zeroes.
 */
export function isHubStatusSnapshot(value: unknown): value is HubStatusSnapshot {
  if (!isRecord(value)) return false
  if (typeof value.generatedAt !== 'string') return false
  if (!Array.isArray(value.clients) || !Array.isArray(value.devices)) return false
  if (!isRecord(value.traffic) || typeof value.traffic.enabled !== 'boolean') return false
  if (value.harnesses !== undefined && !Array.isArray(value.harnesses)) return false
  return true
}

const DEVICE_STATE_ORDER = { online: 0, offline: 1, forgotten: 2 } as const

/**
 * Convert the hub status snapshot into the CLI client report. Device and
 * client counts come only from the hub's own records: adapter sessions are
 * excluded, enroll sessions become pairing attempts, and revoked devices are
 * forgotten rather than active pairings.
 */
export function clientStatusReportFromHubStatus(status: HubStatusSnapshot): ClientStatusReport {
  const activeDevices = new Map<string, HubDeviceInfo>()
  for (const device of status.devices) {
    if (device.revokedAt === undefined) activeDevices.set(device.id, device)
  }
  const trafficEnabled = status.traffic.enabled
  const clients: ClientStatusConnection[] = []
  const pairing: ClientStatusPairing[] = []
  const connectedDeviceIds = new Set<string>()

  const collect = (session: HubClientInfo): void => {
    if (session.kind === 'adapter') return
    const connectedAt = session.connectedAt
    const lastSeenAt = session.lastSeenAt
    const idleMs = Math.max(0, session.idleMs)
    if (session.kind === 'enroll') {
      pairing.push({
        sid: session.sid,
        ...(session.deviceClass ? { deviceClass: session.deviceClass } : {}),
        transport: session.transport,
        connectedAt,
        lastSeenAt,
        idleMs,
        holdPhone: session.holdPhone,
      })
      return
    }
    if (session.kind !== 'device') return
    const deviceId = session.deviceId
    const device = deviceId ? activeDevices.get(deviceId) : undefined
    if (!deviceId || !device) return
    connectedDeviceIds.add(deviceId)
    const deviceLabel = nonEmpty(device.label) ?? nonEmpty(session.deviceLabel) ?? deviceId
    const deviceAlias = nonEmpty(device.alias)
    clients.push({
      sid: session.sid,
      deviceId,
      deviceLabel,
      ...(deviceAlias ? { deviceAlias } : {}),
      ...(session.deviceClass ? { deviceClass: session.deviceClass } : {}),
      transport: session.transport,
      connectedAt,
      lastSeenAt,
      idleMs,
      requests: session.requests,
      ...(trafficEnabled && session.requestsTotal !== undefined
        ? { requestsTotal: session.requestsTotal }
        : {}),
      ...(trafficEnabled && session.bytesIn !== undefined ? { bytesIn: session.bytesIn } : {}),
      ...(trafficEnabled && session.bytesOut !== undefined ? { bytesOut: session.bytesOut } : {}),
      holdPhone: session.holdPhone,
    })
  }

  for (const session of status.clients) collect(session)
  clients.sort((left, right) => left.connectedAt.localeCompare(right.connectedAt))
  pairing.sort((left, right) => left.connectedAt.localeCompare(right.connectedAt))

  const latestConnectedSeen = new Map<string, number>()
  for (const client of clients) {
    const seen = Date.parse(client.lastSeenAt)
    if (!Number.isFinite(seen)) continue
    const current = latestConnectedSeen.get(client.deviceId)
    if (current === undefined || seen > current) latestConnectedSeen.set(client.deviceId, seen)
  }

  const devices: ClientStatusDevice[] = status.devices.map((device) => {
    const online = connectedDeviceIds.has(device.id)
    const state = online ? 'online' : device.revokedAt !== undefined ? 'forgotten' : 'offline'
    const alias = nonEmpty(device.alias)
    const latestSeen = state === 'online' ? latestConnectedSeen.get(device.id) : undefined
    const lastSeenAt =
      state === 'online'
        ? latestSeen !== undefined
          ? new Date(latestSeen).toISOString()
          : device.lastSeenAt
        : device.lastSeenAt
    return {
      id: device.id,
      label: nonEmpty(device.label) ?? device.id,
      ...(alias ? { alias } : {}),
      ...(device.deviceClass ? { deviceClass: device.deviceClass } : {}),
      ...(device.transport ? { lastTransport: device.transport } : {}),
      ...(lastSeenAt !== undefined ? { lastSeenAt } : {}),
      state,
    }
  })
  devices.sort(
    (left, right) =>
      DEVICE_STATE_ORDER[left.state] - DEVICE_STATE_ORDER[right.state] ||
      (left.alias ?? left.label).localeCompare(right.alias ?? right.label) ||
      left.id.localeCompare(right.id)
  )

  return {
    schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
    generatedAt: status.generatedAt,
    available: true,
    pairedDevices: activeDevices.size,
    connectedDevices: Math.min(connectedDeviceIds.size, activeDevices.size),
    traffic: trafficEnabled ? 'available' : 'unavailable',
    clients,
    devices,
    pairing,
  }
}

/** Map hubStatus harnesses into the CLI's paired adapter shape for tables. */
export function pairedAdaptersFromHubStatus(
  harnesses: readonly HubHarness[] | undefined
): CliPairedAdapterStatus[] {
  return (harnesses ?? [])
    .filter((harness) => harness.forgottenAt === undefined)
    .map((harness) => {
      const host = mapHarnessHost(harness.host)
      const lastSeenAt = harness.lastSeenAt !== undefined ? Date.parse(harness.lastSeenAt) : NaN
      const lifecycle = normalizeAdapterLifecycle(harness.lifecycle)
      return {
        id: harness.id,
        kind: harness.kind,
        label: harness.label,
        online: harness.online,
        transport: harness.transport,
        ...(lifecycle ? { lifecycle } : {}),
        ...(harness.adapterVersion ? { version: harness.adapterVersion } : {}),
        ...(host ? { host } : {}),
        ...(Number.isFinite(lastSeenAt) ? { lastSeenAt } : {}),
      }
    })
}

function mapHarnessHost(host: HubHarness['host']): CliPairedAdapterStatus['host'] | undefined {
  if (!host) return undefined
  const mapped: NonNullable<CliPairedAdapterStatus['host']> = {}
  if (host.hostname !== undefined) mapped.hostname = host.hostname
  if (host.platform !== undefined) mapped.platform = host.platform
  if (host.arch !== undefined) mapped.arch = host.arch
  if (host.container !== undefined) mapped.container = host.container.runtime ?? 'other'
  if (host.installMethod !== undefined) mapped.installMethod = host.installMethod
  return Object.keys(mapped).length > 0 ? mapped : undefined
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
