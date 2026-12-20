import { describe, expect, it, vi } from 'vitest'
import {
  claraClientsSnapshotSchema,
  claraDeviceAliasResponseSchema,
  claraDeviceMutationResponseSchema,
  claraDevicePairingResponseSchema,
  claraDevicesResponseSchema,
  claraDevicesRevokeAllResponseSchema,
  claraHarnessPairingResponseSchema,
  type ClaraDeviceAliasResponse,
  type ClaraDeviceMutationResponse,
  type ClaraDevicePairingRequest,
  type ClaraDevicePairingResponse,
  type ClaraDevicesRevokeAllResponse,
  type ClaraHarnessPairingResponse,
} from '@clara/api-contract'
import { MAX_DEVICE_ALIAS_LENGTH } from '@clara/shared-types'
import type { AgentSessionInfo } from '../src/agent.ts'
import { createApiApp } from '../src/api/app.ts'
import type { AccessDependencies, ApiDependencies } from '../src/api/context.ts'
import type { ClientStatusSource } from '../src/client-status.ts'
import type { HarnessManager } from '../src/harness/manager.ts'
import type { DeviceStatusSource } from '../src/hub/devices.ts'
import { PanelAuth } from '../src/panel/auth.ts'
import { PanelControlError } from '../src/panel/controls.ts'
import type { DeviceInfo } from '../src/store/devices.ts'

const NOW = Date.parse('2026-12-20T00:00:00.000Z')
const AUTH = { authorization: 'Bearer secret' }

function createTestApi(extra: Partial<ApiDependencies> = {}) {
  const deps: ApiDependencies = {
    harness: {
      configured: false,
      generation: 1,
      list: () => [],
      listAll: () => [],
      lastError: undefined,
    } as unknown as HarnessManager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    log: () => undefined,
    ...extra,
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers)
  if (!headers.has('authorization')) headers.set('authorization', AUTH.authorization)
  return new Request(`http://clara.local${path}`, { ...init, headers })
}

function jsonRequest(path: string, method: string, value?: unknown): Request {
  return request(path, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(value === undefined ? {} : { body: JSON.stringify(value) }),
  })
}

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

function devicePairingResponse(): ClaraDevicePairingResponse {
  return {
    pairing: {
      id: 'pair-1',
      code: 'clara1_test',
      link: 'https://clara.example/#pair=test',
      wsUrl: 'ws://127.0.0.1:8788/ws',
      room: 'local',
      transport: 'local',
      fingerprint: 'fp',
      expiresAt: new Date(NOW + 60_000).toISOString(),
    },
  }
}

function harnessOffer(transport: 'local' | 'relay' | 'docker' | 'forward' = 'forward') {
  return {
    pairing: {
      id: 'pair-1',
      kind: 'opencode',
      label: 'OpenCode',
      code: 'clara-harness1_test',
      transport,
      ...(transport === 'forward' ? { installMethod: 'ssh' as const } : {}),
      wsUrl: transport === 'forward' ? 'ws://127.0.0.1:9123/ws' : 'ws://127.0.0.1:8788/ws',
      room: 'local',
      fingerprint: 'fp',
      expiresAt: new Date(NOW + 60_000).toISOString(),
      createdAt: new Date(NOW).toISOString(),
    },
    manifest: {
      schemaVersion: 1 as const,
      harness: 'opencode',
      version: '0.1.0',
      install: 'https://clara.example/adapters/opencode/install.sh',
      installSha256: 'a'.repeat(64),
      artifacts: {},
    },
    command: 'curl -fsSL https://clara.example/adapters/opencode/install.sh | sh',
    deepLink: 'clara://adapter?code=clara-harness1_test&kind=opencode',
  } satisfies ClaraHarnessPairingResponse
}

function sources(): {
  devices: DeviceInfo[]
  clientStatus: ClientStatusSource
  deviceStatus: DeviceStatusSource
} {
  const devices = [
    device({
      id: 'dev-1',
      label: 'Desk',
      alias: 'Studio',
      lastDeviceClass: 'desktop',
      lastTransport: 'local',
      lastSeenAt: NOW - 1_000,
    }),
    device({
      id: 'dev-2',
      label: 'Phone',
      lastDeviceClass: 'mobile',
      lastTransport: 'relay',
      lastSeenAt: NOW - 2_000,
    }),
    device({
      id: 'dev-3',
      label: 'Old tablet',
      lastDeviceClass: 'mobile',
      lastTransport: 'local',
      lastSeenAt: NOW - 30_000,
      revokedAt: NOW - 20_000,
    }),
  ]
  const local = [
    session({
      sid: 'local-a',
      kind: 'device',
      deviceId: 'dev-1',
      deviceClass: 'desktop',
      connectedAt: NOW - 5_000,
      lastSeen: NOW - 1_000,
      requests: 2,
      bytesIn: 10,
      bytesOut: 20,
      requestsTotal: 4,
      holdPhone: true,
    }),
    session({
      sid: 'local-b',
      kind: 'device',
      deviceId: 'dev-1',
      connectedAt: NOW - 4_000,
      lastSeen: NOW - 500,
    }),
    session({
      sid: 'enroll-local',
      kind: 'enroll',
      deviceClass: 'mobile',
      connectedAt: NOW - 3_000,
      lastSeen: NOW - 1_000,
    }),
    session({ sid: 'adapter-local', kind: 'adapter', connectedAt: NOW - 2_000 }),
  ]
  const relay = [
    session({
      sid: 'relay-a',
      kind: 'device',
      deviceId: 'dev-2',
      deviceClass: 'mobile',
      connectedAt: NOW - 6_000,
      lastSeen: NOW - 2_000,
    }),
  ]
  return {
    devices,
    clientStatus: {
      localSessions: () => local,
      relaySessions: () => relay,
      devices: () => devices,
      trafficEnabled: () => true,
      now: () => NOW,
    },
    deviceStatus: {
      localSessions: () => local,
      relaySessions: () => relay,
      devices: () => devices,
      now: () => NOW,
    },
  }
}

function fakeAccess(overrides: Partial<AccessDependencies> = {}): AccessDependencies {
  return {
    ...overrides,
  }
}

describe('access API routes', () => {
  it('returns the focused client snapshot and mapped device list from live sources', async () => {
    const source = sources()
    const api = createTestApi({
      access: fakeAccess({
        clientStatus: () => source.clientStatus,
        deviceStatus: () => source.deviceStatus,
      }),
    })

    const clients = await api.fetch(request('/v1/clients'))
    expect(clients.status).toBe(200)
    const snapshot = claraClientsSnapshotSchema.parse(await clients.json())
    expect(snapshot.generatedAt).toBe(new Date(NOW).toISOString())
    expect(snapshot.activePairedDevices).toBe(2)
    expect(snapshot.connectedPairedDevices).toBe(2)
    expect(snapshot.traffic).toBe('available')
    expect(snapshot.clients).toMatchObject([
      {
        sid: 'relay-a',
        deviceId: 'dev-2',
        deviceLabel: 'Phone',
        transport: 'relay',
      },
      {
        sid: 'local-a',
        deviceId: 'dev-1',
        deviceLabel: 'Desk',
        deviceAlias: 'Studio',
        transport: 'local',
        requests: 2,
        requestsTotal: 4,
        bytesIn: 10,
        bytesOut: 20,
        holdPhone: true,
      },
      {
        sid: 'local-b',
        deviceId: 'dev-1',
        deviceLabel: 'Desk',
        deviceAlias: 'Studio',
        transport: 'local',
      },
    ])
    expect(snapshot.pairing).toEqual([
      expect.objectContaining({ sid: 'enroll-local', transport: 'local' }),
    ])
    expect(snapshot.devices).toMatchObject([
      { id: 'dev-2', state: 'online' },
      { id: 'dev-1', state: 'online' },
      { id: 'dev-3', state: 'forgotten' },
    ])

    const devices = await api.fetch(request('/v1/devices'))
    expect(devices.status).toBe(200)
    const body = claraDevicesResponseSchema.parse(await devices.json())
    expect(body.generatedAt).toBe(new Date(NOW).toISOString())
    expect(body.devices).toEqual([
      {
        id: 'dev-1',
        label: 'Desk',
        alias: 'Studio',
        fingerprint: 'fingerprint-dev-1',
        createdAt: new Date(NOW - 100_000).toISOString(),
        lastSeenAt: new Date(NOW - 1_000).toISOString(),
        transport: 'local',
        deviceClass: 'desktop',
        liveSessions: 2,
      },
      {
        id: 'dev-2',
        label: 'Phone',
        fingerprint: 'fingerprint-dev-2',
        createdAt: new Date(NOW - 100_000).toISOString(),
        lastSeenAt: new Date(NOW - 2_000).toISOString(),
        transport: 'relay',
        deviceClass: 'mobile',
        liveSessions: 1,
      },
      {
        id: 'dev-3',
        label: 'Old tablet',
        fingerprint: 'fingerprint-dev-3',
        createdAt: new Date(NOW - 100_000).toISOString(),
        lastSeenAt: new Date(NOW - 30_000).toISOString(),
        transport: 'local',
        deviceClass: 'mobile',
        liveSessions: 0,
        revokedAt: new Date(NOW - 20_000).toISOString(),
      },
    ])
  })

  it('reports unavailable sources and enforces bearer auth and setup gating', async () => {
    const empty = createTestApi()
    const unauthorized = await empty.fetch(new Request('http://clara.local/v1/devices'))
    expect(unauthorized.status).toBe(401)
    expect(await unauthorized.json()).toMatchObject({ error: { code: 'unauthorized' } })

    expect((await empty.fetch(request('/v1/clients'))).status).toBe(503)
    expect(await (await empty.fetch(request('/v1/clients'))).json()).toMatchObject({
      error: { code: 'clients_unavailable' },
    })
    const missingDevices = await empty.fetch(request('/v1/devices'))
    expect(missingDevices.status).toBe(503)
    expect(await missingDevices.json()).toMatchObject({ error: { code: 'devices_unavailable' } })

    const unconfigured = createTestApi({
      panelAuth: () => ({ configured: () => false }) as unknown as PanelAuth,
      access: fakeAccess({ clientStatus: () => sources().clientStatus }),
    })
    const blocked = await unconfigured.fetch(request('/v1/clients'))
    expect(blocked.status).toBe(503)
    expect(await blocked.json()).toMatchObject({ error: { code: 'setup_required' } })
  })

  it('creates and cancels browser pairings and validates their strict body', async () => {
    const createDevicePairing = vi.fn(
      async (_input: ClaraDevicePairingRequest): Promise<ClaraDevicePairingResponse> =>
        devicePairingResponse()
    )
    const cancelDevicePairing = vi.fn()
    const api = createTestApi({
      access: fakeAccess({ createDevicePairing, cancelDevicePairing }),
    })

    const created = await api.fetch(
      jsonRequest('/v1/devices/pairings', 'POST', { localOnly: true })
    )
    expect(created.status).toBe(200)
    expect(claraDevicePairingResponseSchema.parse(await created.json())).toEqual(
      devicePairingResponse()
    )
    expect(createDevicePairing).toHaveBeenCalledWith({ localOnly: true })

    const unknown = await api.fetch(
      jsonRequest('/v1/devices/pairings', 'POST', { localOnly: true, extra: true })
    )
    expect(unknown.status).toBe(400)
    expect(await unknown.json()).toEqual({
      error: { code: 'invalid_body', message: 'Invalid or unknown field: extra' },
    })

    const wrongType = await api.fetch(
      jsonRequest('/v1/devices/pairings', 'POST', { localOnly: 'yes' })
    )
    expect(wrongType.status).toBe(400)
    expect(await wrongType.json()).toEqual({
      error: { code: 'invalid_body', message: 'Invalid or unknown field: localOnly' },
    })

    const malformed = await api.fetch(
      request('/v1/devices/pairings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{not-json',
      })
    )
    expect(malformed.status).toBe(400)
    expect(await malformed.json()).toMatchObject({ error: { code: 'invalid_json' } })
    expect(createDevicePairing).toHaveBeenCalledTimes(1)

    const cancelled = await api.fetch(request('/v1/devices/pairings/pair-1', { method: 'DELETE' }))
    expect(cancelled.status).toBe(200)
    expect(await cancelled.json()).toEqual({ ok: true })
    expect(cancelDevicePairing).toHaveBeenCalledWith('pair-1')

    const unavailable = createTestApi()
    expect((await unavailable.fetch(jsonRequest('/v1/devices/pairings', 'POST', {}))).status).toBe(
      503
    )
    expect(
      (await unavailable.fetch(request('/v1/devices/pairings/pair-1', { method: 'DELETE' }))).status
    ).toBe(503)
  })

  it('sets and clears device aliases with trimming, length, and missing-device errors', async () => {
    const setDeviceAlias = vi.fn(
      (id: string, alias: string | null): ClaraDeviceAliasResponse | undefined => ({
        id,
        alias: alias?.trim() || null,
      })
    )
    const api = createTestApi({ access: fakeAccess({ setDeviceAlias }) })

    const renamed = await api.fetch(jsonRequest('/v1/devices/dev-1', 'PATCH', { alias: ' Desk ' }))
    expect(renamed.status).toBe(200)
    expect(claraDeviceAliasResponseSchema.parse(await renamed.json())).toEqual({
      id: 'dev-1',
      alias: 'Desk',
    })
    expect(setDeviceAlias).toHaveBeenLastCalledWith('dev-1', ' Desk ')

    const cleared = await api.fetch(jsonRequest('/v1/devices/dev-1', 'PATCH', { alias: null }))
    expect(cleared.status).toBe(200)
    expect(await cleared.json()).toEqual({ id: 'dev-1', alias: null })

    const maxLength = 'x'.repeat(MAX_DEVICE_ALIAS_LENGTH)
    const trimmed = await api.fetch(
      jsonRequest('/v1/devices/dev-1', 'PATCH', { alias: `  ${maxLength}  ` })
    )
    expect(trimmed.status).toBe(200)

    const tooLong = await api.fetch(
      jsonRequest('/v1/devices/dev-1', 'PATCH', {
        alias: 'x'.repeat(MAX_DEVICE_ALIAS_LENGTH + 1),
      })
    )
    expect(tooLong.status).toBe(400)
    expect(await tooLong.json()).toEqual({
      error: {
        code: 'invalid_body',
        message: 'Device aliases may be at most 64 characters',
      },
    })
    expect(setDeviceAlias).toHaveBeenCalledTimes(3)

    for (const body of [{}, { alias: 42 }, { alias: 'Desk', label: 'Other' }]) {
      const invalid = await api.fetch(jsonRequest('/v1/devices/dev-1', 'PATCH', body))
      expect(invalid.status).toBe(400)
      expect(await invalid.json()).toMatchObject({ error: { code: 'invalid_body' } })
    }
    expect(setDeviceAlias).toHaveBeenCalledTimes(3)

    setDeviceAlias.mockReturnValueOnce(undefined)
    const missing = await api.fetch(jsonRequest('/v1/devices/missing', 'PATCH', { alias: 'Desk' }))
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({
      error: { code: 'not_found', message: 'That device no longer exists' },
    })
  })

  it('revokes, purges, and revokes all devices while mapping control errors', async () => {
    const revokeDevice = vi.fn((id: string): ClaraDeviceMutationResponse | undefined => ({ id }))
    const purgeDevice = vi.fn((id: string): ClaraDeviceMutationResponse | undefined => ({ id }))
    const revokeAllDevices = vi.fn((): ClaraDevicesRevokeAllResponse => ({ revoked: 2 }))
    const api = createTestApi({
      access: fakeAccess({ revokeDevice, purgeDevice, revokeAllDevices }),
    })

    const revoked = await api.fetch(request('/v1/devices/dev-1', { method: 'DELETE' }))
    expect(revoked.status).toBe(200)
    expect(claraDeviceMutationResponseSchema.parse(await revoked.json())).toEqual({ id: 'dev-1' })
    expect(revokeDevice).toHaveBeenCalledWith('dev-1')

    revokeDevice.mockReturnValueOnce(undefined)
    const missingRevoke = await api.fetch(request('/v1/devices/missing', { method: 'DELETE' }))
    expect(missingRevoke.status).toBe(404)
    expect(await missingRevoke.json()).toEqual({
      error: { code: 'not_found', message: 'That device no longer exists' },
    })

    const purged = await api.fetch(request('/v1/devices/dev-1/purge', { method: 'POST' }))
    expect(purged.status).toBe(200)
    expect(await purged.json()).toEqual({ id: 'dev-1' })
    expect(purgeDevice).toHaveBeenCalledWith('dev-1')

    purgeDevice.mockImplementationOnce(() => {
      throw new PanelControlError(409, 'device_active', 'Revoke this device before deleting it')
    })
    const active = await api.fetch(request('/v1/devices/dev-1/purge', { method: 'POST' }))
    expect(active.status).toBe(409)
    expect(await active.json()).toEqual({
      error: { code: 'device_active', message: 'Revoke this device before deleting it' },
    })

    purgeDevice.mockReturnValueOnce(undefined)
    const missingPurge = await api.fetch(request('/v1/devices/missing/purge', { method: 'POST' }))
    expect(missingPurge.status).toBe(404)
    expect(await missingPurge.json()).toEqual({
      error: { code: 'not_found', message: 'That device no longer exists' },
    })

    const all = await api.fetch(request('/v1/devices/revoke-all', { method: 'POST' }))
    expect(all.status).toBe(200)
    expect(claraDevicesRevokeAllResponseSchema.parse(await all.json())).toEqual({ revoked: 2 })
    expect(revokeAllDevices).toHaveBeenCalledTimes(1)
    expect(revokeDevice).toHaveBeenCalledTimes(2)
    expect(purgeDevice).toHaveBeenCalledTimes(3)
  })

  it('creates adapter pairings with forward targets, cancels them, and maps failures', async () => {
    const inputs: unknown[] = []
    const cancelAdapterPairing = vi.fn(async () => undefined)
    const api = createTestApi({
      createAdapterPairing: async (input) => {
        inputs.push(input)
        return harnessOffer(input.transport ?? 'local')
      },
      access: fakeAccess({ cancelAdapterPairing }),
    })

    const body = {
      kind: 'opencode',
      method: 'ssh',
      transport: 'forward',
      opencodeUrl: 'http://127.0.0.1:4096',
      harnessPath: '/opt/opencode',
      registryId: 'dev',
      forward: {
        alias: 'build-box',
        hostname: 'build.example',
        user: 'dev',
        port: 2222,
        remotePort: 9123,
      },
    }
    const created = await api.fetch(jsonRequest('/v1/harness/pairings', 'POST', body))
    expect(created.status).toBe(200)
    const offer = claraHarnessPairingResponseSchema.parse(await created.json())
    expect(offer.pairing).toMatchObject({
      transport: 'forward',
      installMethod: 'ssh',
      wsUrl: 'ws://127.0.0.1:9123/ws',
    })
    expect(inputs).toEqual([body])

    const unknown = await api.fetch(
      jsonRequest('/v1/harness/pairings', 'POST', { kind: 'opencode', label: 'Nope' })
    )
    expect(unknown.status).toBe(400)
    expect(await unknown.json()).toEqual({
      error: { code: 'invalid_body', message: 'Invalid or unknown field: label' },
    })

    const cancelled = await api.fetch(request('/v1/harness/pairings/pair-1', { method: 'DELETE' }))
    expect(cancelled.status).toBe(200)
    expect(await cancelled.json()).toEqual({ ok: true })
    expect(cancelAdapterPairing).toHaveBeenCalledWith('pair-1')

    const unavailable = createTestApi()
    const createMissing = await unavailable.fetch(
      jsonRequest('/v1/harness/pairings', 'POST', { kind: 'opencode' })
    )
    expect(createMissing.status).toBe(503)
    expect(await createMissing.json()).toMatchObject({ error: { code: 'install_unavailable' } })
    const cancelMissing = await unavailable.fetch(
      request('/v1/harness/pairings/pair-1', { method: 'DELETE' })
    )
    expect(cancelMissing.status).toBe(503)
    expect(await cancelMissing.json()).toMatchObject({ error: { code: 'install_unavailable' } })

    const failing = createTestApi({
      createAdapterPairing: async () => {
        throw new PanelControlError(
          409,
          'ssh_forward_unavailable',
          'The SSH forward is not ready: connection refused'
        )
      },
    })
    const failed = await failing.fetch(
      jsonRequest('/v1/harness/pairings', 'POST', {
        kind: 'opencode',
        method: 'ssh',
        transport: 'forward',
        forward: { alias: 'build-box' },
      })
    )
    expect(failed.status).toBe(409)
    expect(await failed.json()).toEqual({
      error: {
        code: 'ssh_forward_unavailable',
        message: 'The SSH forward is not ready: connection refused',
      },
    })
  })
})
