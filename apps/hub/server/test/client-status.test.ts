import { describe, expect, it } from 'vitest'
import { CLIENT_STATUS_SCHEMA_VERSION } from '@clara/shared-types'
import type { AgentSessionInfo } from '../src/agent.ts'
import { buildClientStatusSnapshot, type ClientStatusSource } from '../src/client-status.ts'
import type { DeviceInfo } from '../src/store/devices.ts'

const NOW = Date.parse('2026-12-19T12:00:00.000Z')

function device(overrides: Partial<DeviceInfo> & { id: string }): DeviceInfo {
  return {
    label: overrides.id,
    fingerprint: `fingerprint-${overrides.id}`,
    createdAt: NOW - 100_000,
    updatedAt: NOW - 10_000,
    ...overrides,
  }
}

function session(
  overrides: Partial<AgentSessionInfo> & { sid: string; kind: AgentSessionInfo['kind'] }
): AgentSessionInfo {
  return {
    connectedAt: NOW - 5_000,
    lastSeen: NOW - 1_000,
    requests: 0,
    bytesIn: 0,
    bytesOut: 0,
    requestsTotal: 0,
    holdPhone: false,
    ...overrides,
  }
}

function source(options: {
  local?: AgentSessionInfo[]
  relay?: AgentSessionInfo[]
  devices?: DeviceInfo[]
  traffic?: boolean
}): ClientStatusSource {
  return {
    localSessions: () => options.local ?? [],
    relaySessions: () => options.relay ?? [],
    devices: () => options.devices ?? [],
    trafficEnabled: () => options.traffic ?? false,
    now: () => NOW,
  }
}

describe('client status snapshot', () => {
  it('filters device, enroll, and adapter sessions and counts paired devices once', () => {
    const snapshot = buildClientStatusSnapshot(
      source({
        devices: [
          device({
            id: 'dev-1',
            label: 'Desk',
            alias: 'Studio',
            lastDeviceClass: 'desktop',
            lastTransport: 'local',
            lastSeenAt: NOW - 5_000,
          }),
          device({
            id: 'dev-2',
            label: 'Phone',
            lastDeviceClass: 'mobile',
            lastTransport: 'relay',
            lastSeenAt: NOW - 5_000,
          }),
          device({
            id: 'dev-3',
            label: 'Tablet',
            lastDeviceClass: 'mobile',
            lastTransport: 'local',
            lastSeenAt: NOW - 30_000,
          }),
          device({
            id: 'dev-revoked',
            label: 'Revoked',
            lastTransport: 'relay',
            lastSeenAt: NOW - 50_000,
            revokedAt: NOW - 40_000,
          }),
        ],
        traffic: true,
        local: [
          session({
            sid: 'local-a',
            kind: 'device',
            deviceId: 'dev-1',
            deviceLabel: 'stale session label',
            connectedAt: NOW - 10_000,
            lastSeen: NOW - 1_500,
            requests: 2,
            bytesIn: 100,
            bytesOut: 200,
            requestsTotal: 5,
            deviceClass: 'desktop',
            holdPhone: true,
          }),
          session({
            sid: 'local-b',
            kind: 'device',
            deviceId: 'dev-1',
            connectedAt: NOW - 9_000,
            lastSeen: NOW - 500,
            requests: 1,
            bytesIn: 10,
            bytesOut: 20,
            requestsTotal: 2,
            deviceClass: 'mobile',
          }),
          session({
            sid: 'enroll-local',
            kind: 'enroll',
            deviceClass: 'mobile',
            connectedAt: NOW - 8_000,
            lastSeen: NOW - 1_000,
          }),
          session({
            sid: 'adapter-local',
            kind: 'adapter',
            adapterId: 'adapter-1',
            harnessId: 'harness-1',
            connectedAt: NOW - 8_500,
            lastSeen: NOW - 100,
          }),
        ],
        relay: [
          session({
            sid: 'relay-a',
            kind: 'device',
            deviceId: 'dev-2',
            deviceLabel: 'Phone session',
            connectedAt: NOW - 7_000,
            lastSeen: NOW - 250,
            bytesIn: 300,
            bytesOut: 400,
            requestsTotal: 9,
            deviceClass: 'mobile',
          }),
          session({
            sid: 'revoked-sid',
            kind: 'device',
            deviceId: 'dev-revoked',
            connectedAt: NOW - 6_000,
          }),
          session({
            sid: 'missing-sid',
            kind: 'device',
            deviceId: 'dev-missing',
            connectedAt: NOW - 5_500,
          }),
          session({
            sid: 'enroll-relay',
            kind: 'enroll',
            connectedAt: NOW - 3_500,
            lastSeen: NOW - 200,
            holdPhone: true,
          }),
          session({
            sid: 'adapter-relay',
            kind: 'adapter',
            adapterId: 'adapter-2',
            connectedAt: NOW - 3_000,
          }),
        ],
      })
    )

    expect(snapshot.schemaVersion).toBe(CLIENT_STATUS_SCHEMA_VERSION)
    expect(snapshot.generatedAt).toBe(new Date(NOW).toISOString())
    expect(snapshot.activePairedDevices).toBe(3)
    expect(snapshot.connectedPairedDevices).toBe(2)
    expect(snapshot.traffic).toBe('available')
    expect(snapshot.clients).toEqual([
      {
        sid: 'local-a',
        deviceId: 'dev-1',
        deviceLabel: 'Desk',
        deviceAlias: 'Studio',
        deviceClass: 'desktop',
        transport: 'local',
        connectedAt: new Date(NOW - 10_000).toISOString(),
        lastSeenAt: new Date(NOW - 1_500).toISOString(),
        idleMs: 1_500,
        requests: 2,
        requestsTotal: 5,
        bytesIn: 100,
        bytesOut: 200,
        holdPhone: true,
      },
      {
        sid: 'local-b',
        deviceId: 'dev-1',
        deviceLabel: 'Desk',
        deviceAlias: 'Studio',
        deviceClass: 'mobile',
        transport: 'local',
        connectedAt: new Date(NOW - 9_000).toISOString(),
        lastSeenAt: new Date(NOW - 500).toISOString(),
        idleMs: 500,
        requests: 1,
        requestsTotal: 2,
        bytesIn: 10,
        bytesOut: 20,
        holdPhone: false,
      },
      {
        sid: 'relay-a',
        deviceId: 'dev-2',
        deviceLabel: 'Phone',
        deviceClass: 'mobile',
        transport: 'relay',
        connectedAt: new Date(NOW - 7_000).toISOString(),
        lastSeenAt: new Date(NOW - 250).toISOString(),
        idleMs: 250,
        requests: 0,
        requestsTotal: 9,
        bytesIn: 300,
        bytesOut: 400,
        holdPhone: false,
      },
    ])
    expect(snapshot.pairing).toEqual([
      {
        sid: 'enroll-local',
        deviceClass: 'mobile',
        transport: 'local',
        connectedAt: new Date(NOW - 8_000).toISOString(),
        lastSeenAt: new Date(NOW - 1_000).toISOString(),
        idleMs: 1_000,
        holdPhone: false,
      },
      {
        sid: 'enroll-relay',
        transport: 'relay',
        connectedAt: new Date(NOW - 3_500).toISOString(),
        lastSeenAt: new Date(NOW - 200).toISOString(),
        idleMs: 200,
        holdPhone: true,
      },
    ])
    expect(snapshot.devices).toEqual([
      {
        id: 'dev-2',
        label: 'Phone',
        deviceClass: 'mobile',
        lastTransport: 'relay',
        lastSeenAt: new Date(NOW - 250).toISOString(),
        state: 'online',
      },
      {
        id: 'dev-1',
        label: 'Desk',
        alias: 'Studio',
        deviceClass: 'desktop',
        lastTransport: 'local',
        lastSeenAt: new Date(NOW - 500).toISOString(),
        state: 'online',
      },
      {
        id: 'dev-3',
        label: 'Tablet',
        deviceClass: 'mobile',
        lastTransport: 'local',
        lastSeenAt: new Date(NOW - 30_000).toISOString(),
        state: 'offline',
      },
      {
        id: 'dev-revoked',
        label: 'Revoked',
        lastTransport: 'relay',
        lastSeenAt: new Date(NOW - 50_000).toISOString(),
        state: 'forgotten',
      },
    ])
    const serialized = JSON.stringify(snapshot)
    expect(serialized).not.toContain('adapter-local')
    expect(serialized).not.toContain('adapter-relay')
    expect(serialized).not.toContain('revoked-sid')
    expect(serialized).not.toContain('missing-sid')
    expect(snapshot.connectedPairedDevices).toBeLessThanOrEqual(snapshot.activePairedDevices)
  })

  it('omits traffic counters and marks traffic unavailable while monitoring is off', () => {
    const snapshot = buildClientStatusSnapshot(
      source({
        devices: [device({ id: 'dev-1', label: 'Desk' })],
        traffic: false,
        local: [
          session({
            sid: 'local-a',
            kind: 'device',
            deviceId: 'dev-1',
            requests: 2,
            bytesIn: 100,
            bytesOut: 200,
            requestsTotal: 5,
          }),
        ],
      })
    )

    expect(snapshot.traffic).toBe('unavailable')
    expect(snapshot.clients[0]).toEqual({
      sid: 'local-a',
      deviceId: 'dev-1',
      deviceLabel: 'Desk',
      transport: 'local',
      connectedAt: new Date(NOW - 5_000).toISOString(),
      lastSeenAt: new Date(NOW - 1_000).toISOString(),
      idleMs: 1_000,
      requests: 2,
      holdPhone: false,
    })
    expect(snapshot.clients[0]).not.toHaveProperty('bytesIn')
    expect(snapshot.clients[0]).not.toHaveProperty('bytesOut')
    expect(snapshot.clients[0]).not.toHaveProperty('requestsTotal')
  })

  it('falls back safely when a paired device label is blank', () => {
    const snapshot = buildClientStatusSnapshot(
      source({
        devices: [device({ id: 'dev-1', label: '   ' })],
        local: [
          session({
            sid: 'local-a',
            kind: 'device',
            deviceId: 'dev-1',
            deviceLabel: 'Session label',
          }),
        ],
      })
    )

    expect(snapshot.clients[0]?.deviceLabel).toBe('Session label')
  })

  it('reports an empty snapshot when no devices or sessions exist', () => {
    const snapshot = buildClientStatusSnapshot(source({}))

    expect(snapshot).toEqual({
      schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
      generatedAt: new Date(NOW).toISOString(),
      activePairedDevices: 0,
      connectedPairedDevices: 0,
      traffic: 'unavailable',
      clients: [],
      devices: [],
      pairing: [],
    })
  })
})
