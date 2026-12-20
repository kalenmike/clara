import type { ClaraDevicesResponse, ClaraHubDeviceInfo } from '@clara/api-contract'
import type { PanelDeviceInfo } from '@clara/shared-types'
import type { AgentSessionInfo } from '../agent.ts'
import type { DeviceInfo } from '../store/devices.ts'

export type DeviceStatusSource = {
  devices: () => readonly DeviceInfo[]
  localSessions: (now: number) => readonly AgentSessionInfo[]
  relaySessions: (now: number) => readonly AgentSessionInfo[]
  now?: () => number
}

/** Count live sessions per device across both transports. */
export function liveSessionsByDevice(
  local: readonly AgentSessionInfo[],
  relay: readonly AgentSessionInfo[]
): Map<string, number> {
  const live = new Map<string, number>()
  for (const session of [...local, ...relay]) {
    if (session.deviceId) live.set(session.deviceId, (live.get(session.deviceId) ?? 0) + 1)
  }
  return live
}

export function toClaraHubDeviceInfo(device: DeviceInfo, liveSessions: number): ClaraHubDeviceInfo {
  return {
    id: device.id,
    label: device.label,
    ...(device.alias ? { alias: device.alias } : {}),
    fingerprint: device.fingerprint,
    createdAt: new Date(device.createdAt).toISOString(),
    ...(device.lastSeenAt !== undefined
      ? { lastSeenAt: new Date(device.lastSeenAt).toISOString() }
      : {}),
    ...(device.lastTransport ? { transport: device.lastTransport } : {}),
    ...(device.lastDeviceClass ? { deviceClass: device.lastDeviceClass } : {}),
    liveSessions,
    ...(device.revokedAt !== undefined
      ? { revokedAt: new Date(device.revokedAt).toISOString() }
      : {}),
  }
}

/** Panel status uses the same mapping as the hub API devices response. */
export function toPanelDeviceInfo(device: DeviceInfo, liveSessions: number): PanelDeviceInfo {
  return toClaraHubDeviceInfo(device, liveSessions)
}

export function buildClaraDevicesResponse(source: DeviceStatusSource): ClaraDevicesResponse {
  const now = source.now?.() ?? Date.now()
  const live = liveSessionsByDevice(source.localSessions(now), source.relaySessions(now))
  return {
    generatedAt: new Date(now).toISOString(),
    devices: source
      .devices()
      .map((device) => toClaraHubDeviceInfo(device, live.get(device.id) ?? 0)),
  }
}
