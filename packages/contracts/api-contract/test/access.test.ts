import { describe, expect, it } from 'vitest'
import {
  claraClientsSnapshotSchema,
  claraDeviceAliasRequestSchema,
  claraDeviceAliasResponseSchema,
  claraDeviceMutationResponseSchema,
  claraDevicePairingCancelResponseSchema,
  claraDevicePairingRequestSchema,
  claraDevicePairingResponseSchema,
  claraDevicePairingSchema,
  claraDevicesResponseSchema,
  claraDevicesRevokeAllResponseSchema,
  claraHarnessForwardTargetSchema,
  claraHarnessPairingCancelResponseSchema,
  claraHarnessPairingRequestSchema,
  claraHarnessPairingResponseSchema,
  claraHarnessPairingSchema,
} from '../src/index.ts'

const generatedAt = '2026-12-20T00:00:00.000Z'

const snapshot = {
  schemaVersion: 2,
  generatedAt,
  activePairedDevices: 2,
  connectedPairedDevices: 1,
  traffic: 'available',
  clients: [
    {
      sid: 'sid-1',
      deviceId: 'device-1',
      deviceLabel: 'Desk',
      deviceAlias: 'Studio',
      deviceClass: 'desktop',
      transport: 'forward',
      connectedAt: generatedAt,
      lastSeenAt: generatedAt,
      idleMs: 1_200,
      requests: 3,
      requestsTotal: 40,
      bytesIn: 100,
      bytesOut: 200,
      holdPhone: false,
    },
  ],
  devices: [
    {
      id: 'device-1',
      label: 'Desk',
      alias: 'Studio',
      deviceClass: 'desktop',
      lastTransport: 'forward',
      lastSeenAt: generatedAt,
      state: 'online',
    },
    {
      id: 'device-2',
      label: 'Phone',
      state: 'forgotten',
    },
  ],
  pairing: [
    {
      sid: 'sid-2',
      deviceClass: 'mobile',
      transport: 'relay',
      connectedAt: generatedAt,
      lastSeenAt: generatedAt,
      idleMs: 0,
      holdPhone: true,
    },
  ],
}

const forwardTarget = {
  alias: 'build-box',
  hostname: 'build.example',
  user: 'deploy',
  port: 22,
  remotePort: 8788,
}

const harnessPairing = {
  id: 'pairing-1',
  kind: 'claude',
  label: 'Claude Code',
  code: 'clara-harness1_code',
  transport: 'forward',
  installMethod: 'ssh',
  wsUrl: 'ws://127.0.0.1:8788/ws',
  room: 'local',
  fingerprint: 'fp',
  expiresAt: generatedAt,
  createdAt: generatedAt,
}

describe('client status and device contracts', () => {
  it('validates the focused client snapshot and its optional fields', () => {
    expect(claraClientsSnapshotSchema.safeParse(snapshot).success).toBe(true)
    expect(
      claraClientsSnapshotSchema.safeParse({
        ...snapshot,
        traffic: 'unavailable',
        clients: [],
        pairing: [],
        devices: [{ id: 'device-3', label: 'Laptop', state: 'offline' }],
      }).success
    ).toBe(true)
  })

  it('rejects malformed client snapshots', () => {
    expect(claraClientsSnapshotSchema.safeParse({ ...snapshot, schemaVersion: 1 }).success).toBe(
      false
    )
    expect(
      claraClientsSnapshotSchema.safeParse({ ...snapshot, activePairedDevices: -1 }).success
    ).toBe(false)
    expect(
      claraClientsSnapshotSchema.safeParse({ ...snapshot, connectedPairedDevices: 1.5 }).success
    ).toBe(false)
    expect(claraClientsSnapshotSchema.safeParse({ ...snapshot, traffic: 'limited' }).success).toBe(
      false
    )
    expect(
      claraClientsSnapshotSchema.safeParse({
        ...snapshot,
        clients: [{ ...snapshot.clients[0], transport: 'docker' }],
      }).success
    ).toBe(false)
    expect(
      claraClientsSnapshotSchema.safeParse({
        ...snapshot,
        devices: [{ ...snapshot.devices[0], state: 'revoked' }],
      }).success
    ).toBe(false)
    expect(
      claraClientsSnapshotSchema.safeParse({
        ...snapshot,
        pairing: [{ ...snapshot.pairing[0], deviceClass: 'tablet' }],
      }).success
    ).toBe(false)
  })

  it('validates the paired devices response', () => {
    const response = {
      generatedAt,
      devices: [
        {
          id: 'device-1',
          label: 'Desk',
          alias: 'Studio',
          fingerprint: 'fp',
          createdAt: generatedAt,
          lastSeenAt: generatedAt,
          transport: 'local',
          deviceClass: 'desktop',
          liveSessions: 1,
        },
      ],
    }
    expect(claraDevicesResponseSchema.safeParse(response).success).toBe(true)
    expect(
      claraDevicesResponseSchema.safeParse({
        ...response,
        devices: [{ ...response.devices[0], fingerprint: undefined }],
      }).success
    ).toBe(false)
    expect(claraDevicesResponseSchema.safeParse({ devices: [] }).success).toBe(false)
  })

  it('validates browser pairing requests strictly', () => {
    expect(claraDevicePairingRequestSchema.safeParse({}).success).toBe(true)
    expect(claraDevicePairingRequestSchema.safeParse({ localOnly: true }).success).toBe(true)
    expect(claraDevicePairingRequestSchema.safeParse({ localOnly: false }).success).toBe(true)
    expect(claraDevicePairingRequestSchema.safeParse({ localOnly: 'yes' }).success).toBe(false)
    expect(claraDevicePairingRequestSchema.safeParse({ extra: true }).success).toBe(false)
  })

  it('validates browser pairing responses and cancellation', () => {
    const pairing = {
      id: 'pairing-1',
      code: 'clara1_code',
      link: 'https://clara.example/#pair=payload',
      wsUrl: 'ws://127.0.0.1:8788/ws',
      room: 'local',
      transport: 'local',
      fingerprint: 'fp',
      expiresAt: generatedAt,
    }
    expect(claraDevicePairingSchema.safeParse(pairing).success).toBe(true)
    expect(claraDevicePairingSchema.safeParse({ ...pairing, transport: 'relay' }).success).toBe(
      true
    )
    expect(claraDevicePairingSchema.safeParse({ ...pairing, transport: 'forward' }).success).toBe(
      false
    )
    expect(claraDevicePairingResponseSchema.safeParse({ pairing }).success).toBe(true)
    expect(claraDevicePairingResponseSchema.safeParse({}).success).toBe(false)
    expect(claraDevicePairingCancelResponseSchema.safeParse({ ok: true }).success).toBe(true)
    expect(claraDevicePairingCancelResponseSchema.safeParse({ ok: false }).success).toBe(false)
  })

  it('validates device alias and mutation payloads', () => {
    expect(claraDeviceAliasRequestSchema.safeParse({ alias: 'Desk MacBook' }).success).toBe(true)
    expect(claraDeviceAliasRequestSchema.safeParse({ alias: null }).success).toBe(true)
    // The hub route enforces the trimmed 64-character limit.
    expect(claraDeviceAliasRequestSchema.safeParse({ alias: 'x'.repeat(65) }).success).toBe(true)
    expect(claraDeviceAliasRequestSchema.safeParse({}).success).toBe(false)
    expect(claraDeviceAliasRequestSchema.safeParse({ alias: 42 }).success).toBe(false)
    expect(claraDeviceAliasRequestSchema.safeParse({ alias: 'Desk', extra: true }).success).toBe(
      false
    )
    expect(
      claraDeviceAliasResponseSchema.safeParse({ id: 'device-1', alias: 'Desk' }).success
    ).toBe(true)
    expect(claraDeviceAliasResponseSchema.safeParse({ id: 'device-1', alias: null }).success).toBe(
      true
    )
    expect(claraDeviceAliasResponseSchema.safeParse({ id: 'device-1' }).success).toBe(false)
    expect(claraDeviceMutationResponseSchema.safeParse({ id: 'device-1' }).success).toBe(true)
    expect(claraDeviceMutationResponseSchema.safeParse({}).success).toBe(false)
  })

  it('validates revoking every device', () => {
    expect(claraDevicesRevokeAllResponseSchema.safeParse({ revoked: 0 }).success).toBe(true)
    expect(claraDevicesRevokeAllResponseSchema.safeParse({ revoked: 3 }).success).toBe(true)
    expect(claraDevicesRevokeAllResponseSchema.safeParse({ revoked: -1 }).success).toBe(false)
    expect(claraDevicesRevokeAllResponseSchema.safeParse({ revoked: 1.5 }).success).toBe(false)
    expect(claraDevicesRevokeAllResponseSchema.safeParse({}).success).toBe(false)
  })
})

describe('adapter pairing contracts', () => {
  it('validates SSH forward targets and trims string fields', () => {
    const parsed = claraHarnessForwardTargetSchema.safeParse({
      alias: ' build-box ',
      hostname: ' build.example ',
      user: ' deploy ',
      port: 22,
      remotePort: 8788,
    })
    expect(parsed.success).toBe(true)
    expect(parsed.success && parsed.data.alias).toBe('build-box')
    expect(claraHarnessForwardTargetSchema.safeParse({}).success).toBe(true)
    expect(claraHarnessForwardTargetSchema.safeParse({ alias: '   ' }).success).toBe(false)
    expect(claraHarnessForwardTargetSchema.safeParse({ alias: 'a'.repeat(129) }).success).toBe(
      false
    )
    expect(claraHarnessForwardTargetSchema.safeParse({ hostname: 'a'.repeat(254) }).success).toBe(
      false
    )
    expect(claraHarnessForwardTargetSchema.safeParse({ user: 'a'.repeat(65) }).success).toBe(false)
    expect(claraHarnessForwardTargetSchema.safeParse({ port: 0 }).success).toBe(false)
    expect(claraHarnessForwardTargetSchema.safeParse({ port: 65_536 }).success).toBe(false)
    expect(claraHarnessForwardTargetSchema.safeParse({ port: 22.5 }).success).toBe(false)
    expect(claraHarnessForwardTargetSchema.safeParse({ remotePort: 0 }).success).toBe(false)
    expect(
      claraHarnessForwardTargetSchema.safeParse({ ...forwardTarget, extra: true }).success
    ).toBe(false)
  })

  it('validates forward adapter pairing requests and rejects unknown fields', () => {
    expect(
      claraHarnessPairingRequestSchema.safeParse({
        kind: 'claude',
        method: 'ssh',
        transport: 'forward',
        wsUrl: 'ws://127.0.0.1:8788/ws',
        opencodeUrl: 'http://127.0.0.1:4096',
        harnessPath: '/opt/claude',
        registryId: 'official',
        forward: forwardTarget,
      }).success
    ).toBe(true)
    expect(
      claraHarnessPairingRequestSchema.safeParse({
        kind: 'pi',
        transport: 'docker',
        wsUrl: 'ws://server:8788/ws',
      }).success
    ).toBe(true)
    expect(
      claraHarnessPairingRequestSchema.safeParse({ kind: 'pi', transport: 'ssh' }).success
    ).toBe(false)
    expect(
      claraHarnessPairingRequestSchema.safeParse({
        kind: 'pi',
        forward: { alias: 'build-box', extra: true },
      }).success
    ).toBe(false)
    expect(claraHarnessPairingRequestSchema.safeParse({ kind: 'pi', unknown: true }).success).toBe(
      false
    )
  })

  it('accepts forward transport and install method on pairing responses', () => {
    expect(claraHarnessPairingSchema.safeParse(harnessPairing).success).toBe(true)
    expect(
      claraHarnessPairingSchema.safeParse({
        ...harnessPairing,
        transport: 'docker',
        installMethod: 'docker',
      }).success
    ).toBe(true)
    expect(
      claraHarnessPairingSchema.safeParse({ ...harnessPairing, installMethod: 'relay' }).success
    ).toBe(false)
    expect(
      claraHarnessPairingSchema.safeParse({ ...harnessPairing, transport: 'ssh' }).success
    ).toBe(false)
    expect(
      claraHarnessPairingResponseSchema.safeParse({
        pairing: harnessPairing,
        deepLink: 'clara://adapter?code=clara-harness1_code&kind=claude',
      }).success
    ).toBe(true)
    expect(claraHarnessPairingCancelResponseSchema.safeParse({ ok: true }).success).toBe(true)
    expect(claraHarnessPairingCancelResponseSchema.safeParse({ ok: false }).success).toBe(false)
  })
})
