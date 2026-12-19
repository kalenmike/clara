import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CLIENT_STATUS_TOKEN_HEADER,
  liveClientStatusHandoff,
  writeClientStatusHandoff,
} from '@clara/runtime-state'
import { CLIENT_STATUS_SCHEMA_VERSION } from '@clara/shared-types'
import type { AgentSessionInfo } from '../src/agent.ts'
import {
  buildClientStatusSnapshot,
  handleClientStatusRequest,
  startClientStatusBridge,
  type ClientStatusBridge,
  type ClientStatusSource,
} from '../src/client-status.ts'
import type { DeviceInfo } from '../src/store/devices.ts'

const NOW = Date.parse('2026-12-19T12:00:00.000Z')
const tempDirs: string[] = []
const bridges: ClientStatusBridge[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-client-status-'))
  tempDirs.push(dir)
  return dir
}

function deadPid(): number {
  for (let pid = 900_000; pid < 901_000; pid += 1) {
    try {
      process.kill(pid, 0)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') return pid
    }
  }
  throw new Error('could not find a free pid')
}

afterEach(async () => {
  for (const bridge of bridges.splice(0)) await bridge.close()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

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

function fakeRequest(options: {
  method?: string
  url?: string
  remoteAddress?: string
  headers?: Record<string, string>
}): IncomingMessage {
  const request = new Readable({ read() {} }) as IncomingMessage
  request.method = options.method ?? 'GET'
  request.url = options.url ?? '/v1/clients'
  request.headers = options.headers ?? {}
  request.socket = {
    remoteAddress: options.remoteAddress ?? '127.0.0.1',
  } as unknown as IncomingMessage['socket']
  return request
}

function fakeResponse(): {
  response: ServerResponse
  headers: Record<string, unknown>
  body: () => string
} {
  let body = ''
  const headers: Record<string, unknown> = {}
  const response = {
    destroyed: false,
    statusCode: 0,
    setHeader(name: string, value: unknown) {
      headers[name.toLowerCase()] = value
      return response
    },
    end(chunk?: string) {
      body = chunk ?? ''
      return response
    },
  } as unknown as ServerResponse
  return { response, headers, body: () => body }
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
})

describe('client status bridge endpoint', () => {
  it('requires the launch token and keeps only GET /v1/clients with no-store responses', async () => {
    const bridge = await startClientStatusBridge({
      source: source({
        devices: [device({ id: 'dev-1', label: 'Desk' })],
        local: [
          session({
            sid: 'local-a',
            kind: 'device',
            deviceId: 'dev-1',
          }),
        ],
      }),
    })
    bridges.push(bridge)
    const base = bridge.url.replace(/\/$/, '')
    const endpoint = `${base}/v1/clients`

    const missing = await fetch(endpoint)
    expect(missing.status).toBe(401)
    expect(missing.headers.get('cache-control')).toBe('no-store')

    const wrong = await fetch(endpoint, {
      headers: { [CLIENT_STATUS_TOKEN_HEADER]: 'not-the-token' },
    })
    expect(wrong.status).toBe(401)

    const method = await fetch(endpoint, {
      method: 'POST',
      headers: { [CLIENT_STATUS_TOKEN_HEADER]: bridge.token },
    })
    expect(method.status).toBe(405)
    expect(method.headers.get('allow')).toBe('GET')
    expect(method.headers.get('cache-control')).toBe('no-store')

    const unknown = await fetch(`${base}/v1/status`, {
      headers: { [CLIENT_STATUS_TOKEN_HEADER]: bridge.token },
    })
    expect(unknown.status).toBe(404)
    expect(unknown.headers.get('cache-control')).toBe('no-store')

    const ok = await fetch(endpoint, {
      headers: { [CLIENT_STATUS_TOKEN_HEADER]: bridge.token },
    })
    expect(ok.status).toBe(200)
    expect(ok.headers.get('cache-control')).toBe('no-store')
    expect(ok.headers.get('content-type')).toContain('application/json')
    expect(await ok.json()).toMatchObject({
      schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
      activePairedDevices: 1,
      connectedPairedDevices: 1,
      clients: [{ sid: 'local-a', deviceId: 'dev-1' }],
    })
  })

  it('denies non-loopback peers before anything else', async () => {
    const { response, headers, body } = fakeResponse()
    await handleClientStatusRequest(
      fakeRequest({
        remoteAddress: '192.168.1.50',
        headers: { [CLIENT_STATUS_TOKEN_HEADER]: 'launch-token' },
      }),
      response,
      { source: source({}), token: 'launch-token' }
    )

    expect(response.statusCode).toBe(403)
    expect(headers['cache-control']).toBe('no-store')
    expect(JSON.parse(body())).toMatchObject({ error: { code: 'forbidden' } })
  })

  it('publishes a private handoff and clears it on close', async () => {
    const dir = tempDir()
    const file = join(dir, 'client-status.json')
    writeClientStatusHandoff(
      {
        schema: 1,
        pid: deadPid(),
        host: '127.0.0.1',
        port: 1,
        url: 'http://127.0.0.1:1/',
        token: 'stale-token',
        startedAt: new Date().toISOString(),
      },
      file
    )

    const bridge = await startClientStatusBridge({
      source: source({}),
      handoffFile: file,
    })
    bridges.push(bridge)

    expect(bridge.host).toBe('127.0.0.1')
    expect(bridge.url).toBe(`http://127.0.0.1:${bridge.port}/`)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    const handoff = liveClientStatusHandoff(file)
    expect(handoff).toMatchObject({
      schema: 1,
      pid: process.pid,
      host: '127.0.0.1',
      port: bridge.port,
      url: bridge.url,
      token: bridge.token,
    })
    expect(handoff?.token).not.toBe('stale-token')

    const response = await fetch(`${handoff!.url}v1/clients`, {
      headers: { [CLIENT_STATUS_TOKEN_HEADER]: handoff!.token },
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
      activePairedDevices: 0,
      connectedPairedDevices: 0,
      clients: [],
      pairing: [],
    })

    await bridge.close()
    expect(existsSync(file)).toBe(false)
    await bridge.close()
  })

  it('rejects startup when the handoff file cannot be written', async () => {
    const dir = tempDir()
    const blocker = join(dir, 'blocker')
    writeFileSync(blocker, 'not a directory')

    await expect(
      startClientStatusBridge({
        source: source({}),
        handoffFile: join(blocker, 'client-status.json'),
      })
    ).rejects.toThrow()
  })
})
