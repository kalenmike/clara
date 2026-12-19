import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CLIENT_STATUS_TOKEN_HEADER,
  clientStatusFile,
  runtimeFile,
  writeClientStatusHandoff,
  writeRuntimeState,
} from '@clara/runtime-state'
import {
  CLIENT_STATUS_SCHEMA_VERSION,
  type ClientStatusConnection,
  type ClientStatusDevice,
  type ClientStatusDeviceState,
  type ClientStatusPairing,
  type ClientStatusReport,
  type ClientStatusSnapshot,
  type PanelConnectionTransport,
} from '@clara/shared-types'
import { commands, renderHelp } from '../src/cli.ts'
import { renderClientsHelp, runClientsCommand } from '../src/commands/clients.ts'
import {
  fetchClientStatusReport,
  parseClientStatusSnapshot,
  unavailableClientStatusReport,
} from '../src/status/client-status.ts'
import { renderClientsReport } from '../src/status/client-view.ts'
import { buildStatusSnapshot, type StatusSnapshot } from '../src/status/snapshot.ts'
import { renderStatusOverview } from '../src/status/summary.ts'
import { applyColorChoice } from '../src/ui/color.ts'

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')
const NOW_ISO = '2026-12-19T12:00:00.000Z'
const NOW_MS = Date.parse(NOW_ISO)
const roots: string[] = []
const originalEnv = new Map<string, string | undefined>()
const touchedEnv = [
  'CLARA_CONFIG_DIR',
  'CLARA_DATA_DIR',
  'CLARA_CACHE_DIR',
  'CLARA_RUNTIME_FILE',
  'CLARA_CLIENT_STATUS_FILE',
  'CLARA_ENGINE_URL',
  'CLARA_ORCHESTRATION_URL',
  'CLARA_ENGINE_TOKEN',
  'CLARA_ORCHESTRATION_TOKEN',
  'CLARA_ENGINE_TOKEN_FILE',
  'CLARA_ORCHESTRATION_TOKEN_FILE',
] as const

function makeEnv(): NodeJS.ProcessEnv {
  const root = mkdtempSync(join(tmpdir(), 'clara-clients-'))
  roots.push(root)
  return {
    ...process.env,
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
    CLARA_RUNTIME_FILE: join(root, 'runtime.json'),
    CLARA_CLIENT_STATUS_FILE: join(root, 'client-status.json'),
  }
}

function useProcessEnv(env: NodeJS.ProcessEnv): void {
  for (const name of touchedEnv) {
    if (!originalEnv.has(name)) originalEnv.set(name, process.env[name])
  }
  for (const name of touchedEnv) {
    const value = env[name]
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
}

function writeLiveRuntime(env: NodeJS.ProcessEnv, state: 'running' | 'stopped' = 'running'): void {
  writeRuntimeState(
    {
      schema: 1,
      state,
      pid: process.pid,
      startedAt: NOW_ISO,
      updatedAt: NOW_ISO,
      version: '1.2.3',
      mode: 'local',
      configDir: env.CLARA_CONFIG_DIR ?? '',
      dataDir: env.CLARA_DATA_DIR ?? '',
    },
    runtimeFile(env)
  )
}

function writeBridgeHandoff(env: NodeJS.ProcessEnv, url: string, token = 'bridge-token'): void {
  const port = Number(new URL(url).port)
  writeClientStatusHandoff(
    {
      schema: 1,
      pid: process.pid,
      host: '127.0.0.1',
      port,
      url,
      token,
      startedAt: NOW_ISO,
    },
    clientStatusFile(env)
  )
}

function connection(overrides: Partial<ClientStatusConnection> = {}): ClientStatusConnection {
  return {
    sid: 'aaaa1111-2222-3333-4444',
    deviceId: 'device-alice',
    deviceLabel: 'Enrolled Alice',
    deviceAlias: 'Alice',
    deviceClass: 'desktop',
    transport: 'local',
    connectedAt: '2026-12-19T11:55:00.000Z',
    lastSeenAt: '2026-12-19T11:59:58.000Z',
    idleMs: 2_000,
    requests: 2,
    requestsTotal: 14,
    bytesIn: 2_048,
    bytesOut: 1_024,
    holdPhone: true,
    ...overrides,
  }
}

function pairing(overrides: Partial<ClientStatusPairing> = {}): ClientStatusPairing {
  return {
    sid: 'cccc1111-2222-3333-4444',
    deviceClass: 'desktop',
    transport: 'relay',
    connectedAt: '2026-12-19T11:59:00.000Z',
    lastSeenAt: '2026-12-19T11:59:59.000Z',
    idleMs: 1_000,
    holdPhone: false,
    ...overrides,
  }
}

function device(
  overrides: Partial<ClientStatusDevice> & { id: string; label: string }
): ClientStatusDevice {
  return {
    state: 'online',
    ...overrides,
  }
}

function defaultDevices(): ClientStatusDevice[] {
  return [
    device({
      id: 'device-alice',
      label: 'Enrolled Alice',
      alias: 'Alice',
      deviceClass: 'desktop',
      lastTransport: 'local',
      state: 'online',
    }),
    device({
      id: 'device-bob',
      label: 'Bob Desktop',
      deviceClass: 'desktop',
      lastTransport: 'relay',
      state: 'online',
    }),
    device({
      id: 'device-carol',
      label: 'Carol Tablet',
      deviceClass: 'mobile',
      lastTransport: 'local',
      lastSeenAt: '2026-12-19T11:30:00.000Z',
      state: 'offline',
    }),
    device({
      id: 'device-dave',
      label: 'Old Phone',
      deviceClass: 'mobile',
      lastTransport: 'relay',
      lastSeenAt: '2026-12-18T12:00:00.000Z',
      state: 'forgotten',
    }),
  ]
}

function snapshotFixture(overrides: Partial<ClientStatusSnapshot> = {}): ClientStatusSnapshot {
  return {
    schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
    generatedAt: NOW_ISO,
    activePairedDevices: 3,
    connectedPairedDevices: 2,
    traffic: 'available',
    clients: [
      connection(),
      connection({
        sid: 'bbbb1111-2222-3333-4444',
        deviceId: 'device-bob',
        deviceLabel: 'Bob Desktop',
        deviceAlias: undefined,
        deviceClass: 'mobile',
        transport: 'relay',
      }),
    ],
    devices: defaultDevices(),
    pairing: [pairing()],
    ...overrides,
  }
}

function reportFixture(
  overrides: Partial<Extract<ClientStatusReport, { available: true }>> = {}
): ClientStatusReport {
  return {
    schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
    generatedAt: NOW_ISO,
    available: true,
    pairedDevices: 3,
    connectedDevices: 2,
    traffic: 'available',
    clients: [
      connection(),
      connection({
        sid: 'bbbb1111-2222-3333-4444',
        deviceId: 'device-bob',
        deviceLabel: 'Bob Desktop',
        deviceAlias: undefined,
        deviceClass: 'mobile',
        transport: 'relay',
      }),
    ],
    devices: defaultDevices(),
    pairing: [pairing()],
    ...overrides,
  }
}

async function startBridge(
  payload: unknown,
  options: { status?: number } = {}
): Promise<{
  url: string
  token: string
  requests: Array<{
    method?: string
    url?: string
    token?: string | string[]
  }>
  close: () => Promise<void>
}> {
  const requests: Array<{ method?: string; url?: string; token?: string | string[] }> = []
  const server = createServer((req, res) => {
    requests.push({
      method: req.method,
      url: req.url,
      token: req.headers[CLIENT_STATUS_TOKEN_HEADER],
    })
    res.statusCode = options.status ?? 200
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(payload))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  return {
    url: `http://127.0.0.1:${port}`,
    token: 'bridge-token',
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

function service(
  name: 'hub' | 'engine' | 'lab' | 'panel' | 'web',
  overrides: Record<string, unknown> = {}
) {
  return {
    name,
    desired: name === 'hub',
    state: 'running',
    url: `http://127.0.0.1:${name === 'hub' ? 8792 : 8789}`,
    port: name === 'hub' ? 8792 : 8789,
    managed: true,
    version: '1.2.3',
    ...overrides,
  }
}

function snapshotWithClients(
  clients: ClientStatusReport,
  overrides: Partial<Parameters<typeof buildStatusSnapshot>[0]> = {}
): StatusSnapshot {
  return buildStatusSnapshot({
    version: '1.2.3',
    generatedAt: NOW_ISO,
    services: [service('hub'), service('engine'), service('lab'), service('panel'), service('web')],
    devices: [{ key: 'hub', device: 'hub', runtime: 'host', connected: true, version: '1.2.3' }],
    adapters: [
      {
        key: 'opencode',
        kind: 'adapter-only-kind',
        device: 'adapter-host-xyz',
        runtime: 'host',
        state: 'running',
        expectedVersion: '1.2.3',
      },
    ],
    clients,
    ...overrides,
  })
}

function sectionLines(overview: string, title: string): string[] {
  const lines = overview.split('\n')
  const start = lines.findIndex((line) => line.startsWith(`${title} `))
  expect(start).toBeGreaterThanOrEqual(0)
  const end = lines.findIndex((line, index) => index > start && line === '')
  return lines.slice(start, end === -1 ? undefined : end)
}

function capture(): {
  logs: string[]
  errors: string[]
  restore: () => void
} {
  const logs: string[] = []
  const errors: string[] = []
  const originalLog = console.log
  const originalError = console.error
  console.log = (...parts: unknown[]) => logs.push(parts.map(String).join(' '))
  console.error = (...parts: unknown[]) => errors.push(parts.map(String).join(' '))
  return {
    logs,
    errors,
    restore: () => {
      console.log = originalLog
      console.error = originalError
    },
  }
}

beforeEach(() => applyColorChoice('never'))

afterEach(() => {
  applyColorChoice('never')
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  for (const [name, value] of originalEnv) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  originalEnv.clear()
  vi.restoreAllMocks()
})

describe('client status bridge helper', () => {
  it('reports hub_down when there is no live hub runtime', async () => {
    const env = makeEnv()
    const fetchImpl = vi.fn<typeof fetch>()
    const report = await fetchClientStatusReport({
      env,
      fetchImpl,
      now: NOW_MS,
    })
    expect(report).toEqual({
      schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
      generatedAt: NOW_ISO,
      available: false,
      reason: 'hub_down',
    })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('reports hub_down when the hub runtime is stopped', async () => {
    const env = makeEnv()
    writeLiveRuntime(env, 'stopped')
    const fetchImpl = vi.fn<typeof fetch>()
    const report = await fetchClientStatusReport({ env, fetchImpl, now: NOW_MS })
    expect(report).toMatchObject({ available: false, reason: 'hub_down' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('reports unsupported when the hub is live without a live bridge handoff', async () => {
    const env = makeEnv()
    writeLiveRuntime(env)
    const fetchImpl = vi.fn<typeof fetch>()
    const report = await fetchClientStatusReport({ env, fetchImpl, now: NOW_MS })
    expect(report).toEqual({
      schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
      generatedAt: NOW_ISO,
      available: false,
      reason: 'unsupported',
    })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('fetches GET /v1/clients with the bridge token and converts the snapshot', async () => {
    const env = makeEnv()
    writeLiveRuntime(env)
    const bridge = await startBridge(snapshotFixture())
    try {
      writeBridgeHandoff(env, bridge.url, bridge.token)
      const report = await fetchClientStatusReport({ env, now: NOW_MS })
      expect(bridge.requests).toHaveLength(1)
      expect(bridge.requests[0]).toMatchObject({
        method: 'GET',
        url: '/v1/clients',
        token: bridge.token,
      })
      expect(report).toMatchObject({
        schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
        generatedAt: NOW_ISO,
        available: true,
        pairedDevices: 3,
        connectedDevices: 2,
        traffic: 'available',
      })
      if (report.available) {
        expect(report.clients).toHaveLength(2)
        expect(report.clients[0]).toMatchObject({
          sid: 'aaaa1111-2222-3333-4444',
          deviceAlias: 'Alice',
        })
        expect(report.pairing).toHaveLength(1)
      }
    } finally {
      await bridge.close()
    }
  })

  it('reports unreachable once for a failed bridge request without retrying', async () => {
    const env = makeEnv()
    writeBridgeHandoff(env, 'http://127.0.0.1:1', 'bridge-token')
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new Error('connection refused')
    })
    const report = await fetchClientStatusReport({
      env,
      hubReachable: true,
      fetchImpl,
      now: NOW_MS,
    })
    expect(report).toEqual({
      schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
      generatedAt: NOW_ISO,
      available: false,
      reason: 'unreachable',
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('reports unreachable for a non-OK response', async () => {
    const env = makeEnv()
    writeBridgeHandoff(env, 'http://127.0.0.1:1', 'bridge-token')
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response('no', {
          status: 500,
          headers: { 'content-type': 'application/json' },
        })
    )
    const report = await fetchClientStatusReport({
      env,
      hubReachable: true,
      fetchImpl,
      now: NOW_MS,
    })
    expect(report).toMatchObject({ available: false, reason: 'unreachable' })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('reports unreachable when the bridge times out', async () => {
    const env = makeEnv()
    let requests = 0
    const server = createServer(() => {
      requests += 1
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as AddressInfo).port
    try {
      writeBridgeHandoff(env, `http://127.0.0.1:${port}`, 'bridge-token')
      const started = Date.now()
      const report = await fetchClientStatusReport({
        env,
        hubReachable: true,
        timeoutMs: 60,
        now: NOW_MS,
      })
      expect(report).toMatchObject({ available: false, reason: 'unreachable' })
      expect(requests).toBe(1)
      expect(Date.now() - started).toBeLessThan(1_000)
    } finally {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it.each([
    [
      'wrong schema version',
      { ...snapshotFixture(), schemaVersion: CLIENT_STATUS_SCHEMA_VERSION + 1 },
    ],
    ['negative count', { ...snapshotFixture(), connectedPairedDevices: -1 }],
    ['unknown traffic mode', { ...snapshotFixture(), traffic: 'on' }],
    ['non-array clients', { ...snapshotFixture(), clients: {} }],
    [
      'missing holdPhone',
      { ...snapshotFixture(), clients: [{ ...connection(), holdPhone: undefined }] },
    ],
    [
      'invalid transport',
      { ...snapshotFixture(), clients: [{ ...connection(), transport: 'ssh' }] },
    ],
    [
      'invalid device class',
      { ...snapshotFixture(), clients: [{ ...connection(), deviceClass: 'tablet' }] },
    ],
    [
      'invalid pairing transport',
      { ...snapshotFixture(), pairing: [{ ...pairing(), transport: 'invalid' }] },
    ],
    ['non-array devices', { ...snapshotFixture(), devices: {} }],
    [
      'invalid device state',
      {
        ...snapshotFixture(),
        devices: [{ ...device({ id: 'd', label: 'D' }), state: 'removed' }],
      },
    ],
    [
      'invalid last known transport',
      {
        ...snapshotFixture(),
        devices: [{ ...device({ id: 'd', label: 'D' }), lastTransport: 'ssh' }],
      },
    ],
    ['empty generatedAt', { ...snapshotFixture(), generatedAt: '' }],
  ])('rejects malformed snapshots: %s', async (_label, payload) => {
    const env = makeEnv()
    writeBridgeHandoff(env, 'http://127.0.0.1:1', 'bridge-token')
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    )
    const report = await fetchClientStatusReport({
      env,
      hubReachable: true,
      fetchImpl,
      now: NOW_MS,
    })
    expect(report).toEqual({
      schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
      generatedAt: NOW_ISO,
      available: false,
      reason: 'unreachable',
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('accepts a validated snapshot without trusting extra fields', () => {
    const parsed = parseClientStatusSnapshot({
      ...snapshotFixture(),
      extra: 'ignored',
    })
    expect(parsed).toMatchObject({
      schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
      activePairedDevices: 3,
    })
    expect(parsed).not.toHaveProperty('extra')
  })
})

describe('status overview CLIENTS section', () => {
  it('places CLIENTS before DEVICES with x/y counts and one compact row per device', () => {
    const report = reportFixture({
      pairedDevices: 4,
      connectedDevices: 2,
      clients: [
        connection({
          deviceId: 'device-alice',
          deviceAlias: 'Alice',
          deviceLabel: 'Enrolled Alice',
        }),
        connection({
          sid: 'multi-relay',
          deviceId: 'device-alice',
          deviceAlias: 'Alice',
          deviceLabel: 'Enrolled Alice',
          transport: 'relay',
        }),
        connection({
          sid: 'multi-forward',
          deviceId: 'device-alice',
          deviceAlias: 'Alice',
          deviceLabel: 'Enrolled Alice',
          transport: 'forward',
        }),
        connection({
          sid: 'phone-local',
          deviceId: 'device-phone',
          deviceAlias: undefined,
          deviceLabel: 'Phone',
          transport: 'local',
        }),
      ],
      pairing: [pairing({ sid: 'pairing-row-excluded' })],
    })
    const snapshot = snapshotWithClients(report)
    const overview = renderStatusOverview(snapshot)
    const clients = sectionLines(overview, 'CLIENTS')
    const devices = sectionLines(overview, 'DEVICES')
    const adapters = sectionLines(overview, 'ADAPTERS')

    expect(overview.indexOf('CLIENTS')).toBeLessThan(overview.indexOf('DEVICES'))
    expect(clients[0]).toBe('CLIENTS 2/4 connected')
    const rows = clients.filter((line) => line.startsWith('  '))
    expect(rows).toHaveLength(2)
    expect(rows[0]).toContain('Alice')
    expect(rows[0]).toContain('* local, relay, forward')
    expect(rows[1]).toContain('Phone')
    expect(rows[1]).toContain('* local')
    expect(clients.join('\n')).not.toContain('pairing-row-excluded')
    expect(clients.join('\n')).not.toContain('Enrolled Alice')
    expect(clients.join('\n')).not.toContain('adapter-only-kind')
    expect(clients.join('\n')).not.toContain('adapter-host-xyz')
    expect(devices.join('\n')).toContain('DEVICES 1/1 connected')
    expect(adapters.join('\n')).toContain('ADAPTERS 1/1 running')

    applyColorChoice('always')
    const colored = renderStatusOverview(snapshot).replace(ANSI, '')
    const coloredClients = sectionLines(colored, 'CLIENTS')
    expect(coloredClients.join('\n')).toContain('● local, relay, forward')
  })

  it('shows an available zero client count with no rows', () => {
    const report = reportFixture({
      pairedDevices: 4,
      connectedDevices: 0,
      clients: [],
      pairing: [pairing({ sid: 'pairing-zero' })],
    })
    const overview = renderStatusOverview(snapshotWithClients(report))
    const clients = sectionLines(overview, 'CLIENTS')
    expect(clients[0]).toBe('CLIENTS 0/4 connected')
    expect(clients.filter((line) => line.startsWith('  '))).toHaveLength(0)
    expect(clients.join('\n')).not.toContain('pairing-zero')
  })

  it.each(['hub_down', 'unsupported', 'unreachable'] as const)(
    'shows CLIENTS unavailable for %s with no counts or rows',
    (reason) => {
      const snapshot = snapshotWithClients(unavailableClientStatusReport(reason, NOW_ISO))
      const overview = renderStatusOverview(snapshot)
      const clients = sectionLines(overview, 'CLIENTS')
      expect(clients).toEqual(['CLIENTS unavailable'])
      expect(overview).not.toContain('CLIENTS 0/')
    }
  )

  it('defaults an omitted clients report from the hub state', () => {
    const up = snapshotWithClients(unavailableClientStatusReport('unsupported', NOW_ISO))
    const withoutClients = buildStatusSnapshot({
      version: '1.2.3',
      generatedAt: NOW_ISO,
      services: [service('hub')],
      devices: [],
      adapters: [],
    })
    expect(withoutClients.clients).toMatchObject({ available: false, reason: 'unsupported' })
    expect(withoutClients.clients).toEqual(up.clients)

    const down = buildStatusSnapshot({
      version: '1.2.3',
      generatedAt: NOW_ISO,
      services: [service('hub', { state: 'stopped' })],
      devices: [],
      adapters: [],
    })
    expect(down.clients).toMatchObject({ available: false, reason: 'hub_down' })
  })

  it('aligns client labels with every other overview section', () => {
    const report = reportFixture({
      pairedDevices: 1,
      connectedDevices: 1,
      clients: [
        connection({
          deviceId: 'long-device',
          deviceAlias: 'a-very-long-client-device-label-that-pushes-the-column',
          deviceLabel: 'ignored',
          transport: 'local',
        }),
      ],
      pairing: [],
    })
    const snapshot = snapshotWithClients(report)
    const overview = renderStatusOverview(snapshot)
    const labels = [
      'engine',
      'lab',
      'panel',
      'web',
      'hub',
      'a-very-long-client-device-label-that-pushes-the-column',
      'adapter-only-kind',
    ]
    const width = Math.max(...labels.map((label) => label.replace(ANSI, '').length))
    for (const line of overview.split('\n').filter((entry) => entry.startsWith('  '))) {
      const plain = line.replace(ANSI, '')
      expect(plain.slice(2 + width + 2).trim().length).toBeGreaterThan(0)
      expect(plain.charAt(2 + width)).toBe(' ')
      expect(plain.charAt(2 + width + 1)).toBe(' ')
    }
  })
})

describe('clients status human report', () => {
  it('renders headline, breakdown, live connection table, traffic, and pairing separately', () => {
    const report = reportFixture({
      pairedDevices: 4,
      connectedDevices: 2,
      traffic: 'available',
      clients: [
        connection({
          sid: 'aaaa1111-2222-3333-4444',
          deviceId: 'device-alice',
          deviceAlias: 'Alice Phone',
          deviceLabel: 'Enrolled iPhone',
          deviceClass: 'mobile',
          transport: 'local',
          connectedAt: '2026-12-19T11:55:00.000Z',
          idleMs: 2_000,
          requests: 2,
          requestsTotal: 14,
          bytesIn: 2_048,
          bytesOut: 1_024,
        }),
        connection({
          sid: 'bbbb1111-2222-3333-4444',
          deviceId: 'device-bob',
          deviceAlias: undefined,
          deviceLabel: 'Bob Desktop',
          deviceClass: undefined,
          transport: 'relay',
          connectedAt: '2026-12-19T11:58:00.000Z',
          idleMs: 61_000,
          requests: 1,
          requestsTotal: 3,
          bytesIn: 0,
          bytesOut: 512,
        }),
      ],
      pairing: [
        pairing({
          sid: 'cccc1111-2222-3333-4444',
          deviceClass: 'desktop',
          transport: 'relay',
          connectedAt: '2026-12-19T11:59:00.000Z',
          idleMs: 1_000,
        }),
      ],
    })
    const output = renderClientsReport(report, { now: NOW_MS })
    const [clientsPart, pairingPart] = output.split('PAIRING ATTEMPTS')

    expect(output).toContain('2/4 connected')
    expect(output).toContain('2 active connections')
    expect(output).toContain('Pairing attempts: 1')
    expect(output).toContain('Transport: local 1, relay 1')
    expect(output).toContain('Class: mobile 1, unknown 1')
    expect(output).toContain('CONNECTED')
    expect(output).toContain('IN FLIGHT')
    expect(output).toContain('REQUESTS')
    expect(output).toContain('  IN ')
    expect(output).toContain(' OUT')
    expect(output).toContain('Alice Phone')
    expect(output).not.toContain('Enrolled iPhone')
    expect(output).toContain('Bob Desktop')
    expect(output).toContain('aaaa1111…')
    expect(output).toContain('bbbb1111…')
    expect(output).not.toContain('aaaa1111-2222-3333-4444')
    expect(output).toContain('5m 0s')
    expect(output).toContain('2s')
    expect(output).toContain('1m 1s')
    expect(clientsPart).toContain('14')
    expect(clientsPart).toContain('2.0 KB')
    expect(clientsPart).toContain('1.0 KB')
    expect(clientsPart).not.toContain('cccc1111')
    expect(output).not.toContain('Traffic counters are off')
    expect(pairingPart).toBeDefined()
    expect(pairingPart).toContain('(1)')
    expect(pairingPart).toContain('cccc1111…')
    expect(pairingPart).toContain('CONNECTION')
    expect(pairingPart).not.toContain('aaaa1111')
  })

  it('omits traffic columns and notes that counters are off when traffic is unavailable', () => {
    const report = reportFixture({
      traffic: 'unavailable',
      clients: [
        connection({
          sid: 'aaaa1111-2222-3333-4444',
          requestsTotal: undefined,
          bytesIn: undefined,
          bytesOut: undefined,
        }),
      ],
      pairing: [],
    })
    const output = renderClientsReport(report, { now: NOW_MS })
    const header = output.split('\n').find((line) => line.startsWith('CLIENT '))
    expect(header).toBeDefined()
    expect(header).toContain('IN FLIGHT')
    expect(header).not.toContain('REQUESTS')
    expect(header).not.toContain('OUT')
    expect(output).not.toContain('2.0 KB')
    expect(output).toContain('Traffic counters are off')
    expect(output).toContain('PAIRING ATTEMPTS (0)')
    expect(output).toContain('none')
  })

  it('handles an available report with no paired clients', () => {
    const output = renderClientsReport(
      reportFixture({
        pairedDevices: 3,
        connectedDevices: 0,
        clients: [],
        devices: [],
        pairing: [],
      }),
      { now: NOW_MS }
    )
    expect(output).toContain('0/3 connected')
    expect(output).toContain('0 active connections')
    expect(output).toContain('No paired clients are registered.')
    expect(output).toContain('Transport: none')
    expect(output).toContain('Class: none')
  })

  it('lists online, offline, and forgotten devices in that order with state colors', () => {
    applyColorChoice('always')
    const report = reportFixture({
      pairedDevices: 4,
      connectedDevices: 1,
      clients: [
        connection({
          deviceId: 'device-alice',
          deviceAlias: 'Alice Phone',
          deviceLabel: 'Enrolled iPhone',
          transport: 'local',
        }),
      ],
      devices: [
        device({
          id: 'device-dave',
          label: 'Old Phone',
          state: 'forgotten',
          lastTransport: 'relay',
          lastSeenAt: '2026-12-18T12:00:00.000Z',
        }),
        device({
          id: 'device-carol',
          label: 'Carol Tablet',
          state: 'offline',
          lastTransport: 'local',
          lastSeenAt: '2026-12-19T11:30:00.000Z',
        }),
        device({
          id: 'device-alice',
          label: 'Enrolled iPhone',
          alias: 'Alice Phone',
          state: 'online',
          lastTransport: 'local',
        }),
      ],
      pairing: [],
    })
    const colored = renderClientsReport(report, { now: NOW_MS })
    expect(colored).toContain('\u001b[32m●')
    expect(colored).toContain('\u001b[32monline')
    expect(colored).toContain('\u001b[31m●')
    expect(colored).toContain('\u001b[31moffline')
    expect(colored).toContain('\u001b[32m● local')
    expect(colored).toContain('\u001b[31m● local')
    expect(colored).toContain('\u001b[2m○')
    expect(colored).toContain('\u001b[2mforgotten')

    applyColorChoice('never')
    const plain = renderClientsReport(report, { now: NOW_MS })
    expect(plain).toContain('1/4 connected · 1 active connection · 1 offline · 1 forgotten')
    expect(plain).toContain('State: online 1, offline 1, forgotten 1')
    expect(plain).toContain('Alice Phone')
    expect(plain).toContain('Carol Tablet')
    expect(plain).toContain('Old Phone')
    const alice = plain.indexOf('Alice Phone')
    const carol = plain.indexOf('Carol Tablet')
    const oldPhone = plain.indexOf('Old Phone')
    expect(alice).toBeLessThan(carol)
    expect(carol).toBeLessThan(oldPhone)
    expect(plain).toContain('30m 0s')
    expect(plain).toContain('1d 0h')
  })

  it.each([
    ['hub_down', 'hub_down'],
    ['unsupported', 'unsupported'],
    ['unreachable', 'unreachable'],
  ] as const)('shows a clear %s unavailable message', (reason, token) => {
    const output = renderClientsReport(unavailableClientStatusReport(reason, NOW_ISO))
    expect(output).toContain('Clients unavailable')
    expect(output).toContain(token)
    expect(output).not.toContain('0/')
  })
})

describe('clients command and help', () => {
  it('registers clients in the command table and main help with its own help text', () => {
    expect(commands.some((command) => command.name === 'clients')).toBe(true)
    expect(renderHelp()).toContain('clients')
    expect(renderHelp()).toContain('clara clients status')
    const help = renderHelp('clients')
    expect(help).toContain('clara clients status [--json]')
    expect(help).toContain('--json')
    expect(help).toContain('machine-readable client status report')
    expect(renderHelp('clients', ['status'])).toBe(help)
    expect(renderClientsHelp(['status'])).toBe(help)
    expect(renderClientsHelp(['nope'])).toContain('unknown clients command: nope')
  })

  it('prints help and rejects unknown subcommands, options, and targets', async () => {
    const captured = capture()
    try {
      expect(await runClientsCommand(['--help'])).toBe(0)
      expect(captured.logs.join('\n')).toContain('clara clients status [--json]')
      captured.logs.length = 0
      expect(await runClientsCommand(['help'])).toBe(0)
      expect(captured.logs.join('\n')).toContain('Clara clients')
      await expect(runClientsCommand(['nope'])).rejects.toThrow('unknown clients command: nope')
      await expect(runClientsCommand(['status', '--wat'])).rejects.toThrow('unknown option: --wat')
      await expect(runClientsCommand(['status', 'extra'])).rejects.toThrow(
        'clients status does not accept targets: extra'
      )
    } finally {
      captured.restore()
    }
  })

  it('emits the focused versioned ClientStatusReport JSON, not the full snapshot', async () => {
    const env = makeEnv()
    useProcessEnv(env)
    writeLiveRuntime(env)
    const bridge = await startBridge(snapshotFixture())
    const captured = capture()
    try {
      writeBridgeHandoff(env, bridge.url, bridge.token)
      expect(await runClientsCommand(['status', '--json'])).toBe(0)
      const report = JSON.parse(captured.logs.join('\n')) as Record<string, unknown>
      expect(report).toMatchObject({
        schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
        generatedAt: NOW_ISO,
        available: true,
        pairedDevices: 3,
        connectedDevices: 2,
        traffic: 'available',
      })
      expect(Array.isArray(report.clients)).toBe(true)
      expect(Array.isArray(report.devices)).toBe(true)
      expect(Array.isArray(report.pairing)).toBe(true)
      expect(report).not.toHaveProperty('services')
      expect(report).not.toHaveProperty('summary')
      expect(report).not.toHaveProperty('engineRunners')
      expect(bridge.requests).toHaveLength(1)
    } finally {
      captured.restore()
      await bridge.close()
    }
  })

  it('exits 0 with unavailable JSON for each reason and never reports zero clients', async () => {
    const env = makeEnv()
    useProcessEnv(env)
    const captured = capture()
    try {
      expect(await runClientsCommand(['status', '--json'])).toBe(0)
      expect(JSON.parse(captured.logs.join('\n'))).toEqual({
        schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
        generatedAt: expect.any(String),
        available: false,
        reason: 'hub_down',
      })

      captured.logs.length = 0
      writeLiveRuntime(env)
      expect(await runClientsCommand(['status', '--json'])).toBe(0)
      expect(JSON.parse(captured.logs.join('\n'))).toMatchObject({
        available: false,
        reason: 'unsupported',
      })

      captured.logs.length = 0
      const bridge = await startBridge(snapshotFixture(), { status: 503 })
      try {
        writeBridgeHandoff(env, bridge.url, bridge.token)
        expect(await runClientsCommand(['status', '--json'])).toBe(0)
        const report = JSON.parse(captured.logs.join('\n')) as Record<string, unknown>
        expect(report).toMatchObject({ available: false, reason: 'unreachable' })
        expect(report).not.toHaveProperty('clients')
        expect(report).not.toHaveProperty('pairedDevices')
        expect(report).not.toHaveProperty('connectedDevices')
      } finally {
        await bridge.close()
      }
    } finally {
      captured.restore()
    }
  })

  it('prints human unavailable output for each reason and exits 0', async () => {
    const env = makeEnv()
    useProcessEnv(env)
    const captured = capture()
    try {
      expect(await runClientsCommand(['status'])).toBe(0)
      expect(captured.logs.join('\n')).toContain('hub_down')

      captured.logs.length = 0
      writeLiveRuntime(env)
      expect(await runClientsCommand(['status'])).toBe(0)
      expect(captured.logs.join('\n')).toContain('unsupported')

      captured.logs.length = 0
      const bridge = await startBridge({ malformed: true })
      try {
        writeBridgeHandoff(env, bridge.url, bridge.token)
        expect(await runClientsCommand(['status'])).toBe(0)
        expect(captured.logs.join('\n')).toContain('unreachable')
      } finally {
        await bridge.close()
      }
    } finally {
      captured.restore()
    }
  })

  it('prints the detailed human report from the live bridge', async () => {
    const env = makeEnv()
    useProcessEnv(env)
    writeLiveRuntime(env)
    const live = snapshotFixture({
      clients: [
        connection({
          connectedAt: new Date(Date.now() - 65_000).toISOString(),
          deviceAlias: 'Alice Live',
        }),
      ],
      pairing: [pairing()],
    })
    const bridge = await startBridge(live)
    const captured = capture()
    try {
      writeBridgeHandoff(env, bridge.url, bridge.token)
      expect(await runClientsCommand(['status'])).toBe(0)
      const output = captured.logs.join('\n')
      expect(output).toContain('2/3 connected')
      expect(output).toContain('1 active connection')
      expect(output).toContain('Pairing attempts: 1')
      expect(output).toContain('Alice Live')
      expect(output).toContain('IN FLIGHT')
      expect(output).toContain('REQUESTS')
      expect(output).toContain('PAIRING ATTEMPTS (1)')
      expect(output).toMatch(/\d+m \d+s/)
    } finally {
      captured.restore()
      await bridge.close()
    }
  })

  it('accepts an explicit status subcommand', async () => {
    const env = makeEnv()
    useProcessEnv(env)
    const captured = capture()
    try {
      expect(await runClientsCommand(['status'])).toBe(0)
      expect(captured.logs.join('\n')).toContain('Clients unavailable (hub_down)')
    } finally {
      captured.restore()
    }
  })

  it('accepts only known transport names when rendering breakdowns', () => {
    const transports: PanelConnectionTransport[] = ['local', 'relay', 'forward']
    const report = reportFixture({
      clients: transports.map((transport, index) =>
        connection({
          sid: `conn-${index}`,
          deviceId: `device-${index}`,
          deviceLabel: `Device ${index}`,
          deviceAlias: undefined,
          transport,
        })
      ),
    })
    const output = renderClientsReport(report, { now: NOW_MS })
    expect(output).toContain('Transport: local 1, relay 1, forward 1')
  })
})
