import {
  CLIENT_STATUS_SCHEMA_VERSION,
  type ClientStatusConnection,
  type ClientStatusDevice,
  type ClientStatusPairing,
  type ClientStatusSnapshot,
  type PanelConnectionTransport,
} from '@clara/shared-types'
import type { AgentSessionInfo } from './agent.ts'
import type { DeviceInfo } from './store/devices.ts'

export type ClientStatusSource = {
  localSessions: (now: number) => readonly AgentSessionInfo[]
  relaySessions: (now: number) => readonly AgentSessionInfo[]
  devices: () => readonly DeviceInfo[]
  trafficEnabled: () => boolean
  now?: () => number
}

/** Build the read-only client view from the same live sessions the panel reads. */
export function buildClientStatusSnapshot(
  source: ClientStatusSource,
  now = source.now?.() ?? Date.now()
): ClientStatusSnapshot {
  const allDevices = source.devices()
  const activeDevices = new Map<string, DeviceInfo>()
  for (const device of allDevices) {
    if (device.revokedAt === undefined) activeDevices.set(device.id, device)
  }
  const trafficEnabled = source.trafficEnabled()
  const clients: ClientStatusConnection[] = []
  const pairing: ClientStatusPairing[] = []
  const connectedDeviceIds = new Set<string>()

  const collect = (
    sessions: readonly AgentSessionInfo[],
    transport: PanelConnectionTransport
  ): void => {
    for (const session of sessions) {
      if (session.kind === 'adapter') continue
      const connectedAt = new Date(session.connectedAt).toISOString()
      const lastSeenAt = new Date(session.lastSeen).toISOString()
      const idleMs = Math.max(0, now - session.lastSeen)
      if (session.kind === 'enroll') {
        pairing.push({
          sid: session.sid,
          ...(session.deviceClass ? { deviceClass: session.deviceClass } : {}),
          transport,
          connectedAt,
          lastSeenAt,
          idleMs,
          holdPhone: session.holdPhone,
        })
        continue
      }
      if (session.kind !== 'device') continue
      const deviceId = session.deviceId
      const device = deviceId ? activeDevices.get(deviceId) : undefined
      if (!deviceId || !device) continue
      connectedDeviceIds.add(deviceId)
      const deviceLabel = nonEmpty(device.label) ?? nonEmpty(session.deviceLabel) ?? deviceId
      const deviceAlias = nonEmpty(device.alias)
      clients.push({
        sid: session.sid,
        deviceId,
        deviceLabel,
        ...(deviceAlias ? { deviceAlias } : {}),
        ...(session.deviceClass ? { deviceClass: session.deviceClass } : {}),
        transport,
        connectedAt,
        lastSeenAt,
        idleMs,
        requests: session.requests,
        ...(trafficEnabled
          ? {
              requestsTotal: session.requestsTotal,
              bytesIn: session.bytesIn,
              bytesOut: session.bytesOut,
            }
          : {}),
        holdPhone: session.holdPhone,
      })
    }
  }

  collect(source.localSessions(now), 'local')
  collect(source.relaySessions(now), 'relay')
  clients.sort((left, right) => left.connectedAt.localeCompare(right.connectedAt))
  pairing.sort((left, right) => left.connectedAt.localeCompare(right.connectedAt))

  const latestConnectedSeen = new Map<string, number>()
  for (const client of clients) {
    const seen = Date.parse(client.lastSeenAt)
    const current = latestConnectedSeen.get(client.deviceId)
    if (current === undefined || seen > current) latestConnectedSeen.set(client.deviceId, seen)
  }
  const devices: ClientStatusDevice[] = allDevices.map((device) => {
    const online = connectedDeviceIds.has(device.id)
    const state = online ? 'online' : device.revokedAt !== undefined ? 'forgotten' : 'offline'
    const alias = nonEmpty(device.alias)
    const lastSeenAt =
      state === 'online'
        ? (latestConnectedSeen.get(device.id) ?? device.lastSeenAt)
        : device.lastSeenAt
    return {
      id: device.id,
      label: nonEmpty(device.label) ?? device.id,
      ...(alias ? { alias } : {}),
      ...(device.lastDeviceClass ? { deviceClass: device.lastDeviceClass } : {}),
      ...(device.lastTransport ? { lastTransport: device.lastTransport } : {}),
      ...(lastSeenAt !== undefined ? { lastSeenAt: new Date(lastSeenAt).toISOString() } : {}),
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
    generatedAt: new Date(now).toISOString(),
    activePairedDevices: activeDevices.size,
    connectedPairedDevices: Math.min(connectedDeviceIds.size, activeDevices.size),
    traffic: trafficEnabled ? 'available' : 'unavailable',
    clients,
    devices,
    pairing,
  }
}

const DEVICE_STATE_ORDER = { online: 0, offline: 1, forgotten: 2 } as const

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}
