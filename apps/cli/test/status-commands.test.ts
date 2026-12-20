import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { PairedAdapterStatus } from '@clara/hub-server/status'
import { clientStatusFile, writeClientStatusHandoff, writeRuntimeState } from '@clara/runtime-state'
import { CLIENT_STATUS_SCHEMA_VERSION, type ClientStatusReport } from '@clara/shared-types'
import { runAdapters } from '../src/commands/adapters.ts'
import { runDevicesCommand } from '../src/commands/devices.ts'
import { runInstallCommand } from '../src/commands/install.ts'
import { runRegistryCommand } from '../src/commands/registry.ts'
import { runServicesCommand, runStatus } from '../src/commands/service.ts'
import { applyColorChoice } from '../src/ui/color.ts'

const roots: string[] = []
const original = new Map<string, string | undefined>()
const touched = [
  'CLARA_CONFIG_DIR',
  'CLARA_DATA_DIR',
  'CLARA_CACHE_DIR',
  'CLARA_RUNTIME_FILE',
  'CLARA_ENGINE_URL',
  'CLARA_ORCHESTRATION_URL',
  'CLARA_ENGINE_TOKEN',
  'CLARA_ORCHESTRATION_TOKEN',
  'CLARA_ENGINE_TOKEN_FILE',
  'CLARA_ORCHESTRATION_TOKEN_FILE',
  'CLARA_API_URL',
  'CLARA_API_TOKEN',
  'CLARA_API_TOKEN_FILE',
  'CLARA_CLIENT_STATUS_FILE',
] as const

function rememberEnv(): void {
  for (const name of touched) if (!original.has(name)) original.set(name, process.env[name])
}

function isolateEnv(): string {
  rememberEnv()
  const root = mkdtempSync(join(tmpdir(), 'clara-status-commands-'))
  roots.push(root)
  process.env.CLARA_CONFIG_DIR = join(root, 'config')
  process.env.CLARA_DATA_DIR = join(root, 'data')
  process.env.CLARA_CACHE_DIR = join(root, 'cache')
  process.env.CLARA_RUNTIME_FILE = join(root, 'runtime.json')
  process.env.CLARA_ENGINE_URL = 'http://127.0.0.1:1'
  delete process.env.CLARA_ORCHESTRATION_URL
  delete process.env.CLARA_ENGINE_TOKEN
  delete process.env.CLARA_ORCHESTRATION_TOKEN
  delete process.env.CLARA_ENGINE_TOKEN_FILE
  delete process.env.CLARA_ORCHESTRATION_TOKEN_FILE
  delete process.env.CLARA_API_URL
  delete process.env.CLARA_API_TOKEN
  delete process.env.CLARA_API_TOKEN_FILE
  delete process.env.CLARA_CLIENT_STATUS_FILE
  return root
}

function capture(): { logs: string[]; errors: string[]; restore: () => void } {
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

afterEach(() => {
  applyColorChoice('never')
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  for (const [name, value] of original) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  original.clear()
})

type Snapshot = {
  schemaVersion: number
  generatedAt: string
  version: string
  role: string
  hub: {
    name: string
    state: string
    reachable: boolean
    desired: boolean
    expectedVersion?: string
    drift: boolean
  }
  services: Array<{
    name: string
    desired: boolean
    observed: string
    expectedVersion?: string
    actualVersion?: string
    drift: boolean
  }>
  devices: Array<{ observed: string; expectedVersion?: string; drift: boolean }>
  adapters: Array<{ observed: string; expectedVersion?: string; drift: boolean }>
  summary: {
    services: { running: number; total: number }
    devices: { connected: number; total: number }
    adapters: { running: number; total: number }
    drift: { services: number; devices: number; adapters: number; total: number }
  }
  hubs: unknown[]
  pairedAdapters: unknown[]
  clients: ClientStatusReport
  engineRunners: unknown
  consumers: unknown[]
  device: unknown
  runnerControl: unknown
}

async function jsonOutput(run: () => Promise<number>, logs: string[]): Promise<Snapshot> {
  logs.length = 0
  expect(await run()).toBe(0)
  return JSON.parse(logs.join('\n')) as Snapshot
}

type FullStatusOutput = {
  clients: ClientStatusReport
  pairedAdapters: PairedAdapterStatus[]
  services: Snapshot['services']
  devices: Snapshot['devices']
  adapters: Array<{
    kind: string
    device: string
    runtime: string
    state: string
    version?: string
  }>
}

const HUB_GENERATED_AT = '2026-12-19T12:00:00.000Z'

function hubStatusFixture() {
  return {
    apiVersion: 1,
    generatedAt: HUB_GENERATED_AT,
    harnesses: [
      {
        id: 'harness-remote-1',
        harnessId: 'harness-id-1',
        kind: 'opencode',
        label: 'OpenCode Studio',
        transport: 'relay',
        online: true,
        host: {
          hostname: 'studio',
          platform: 'linux',
          arch: 'x64',
          installMethod: 'local',
        },
        adapterVersion: '0.2.0',
        protocolVersion: 4,
        requiredProtocolVersion: 4,
        outdated: false,
        credentialConfigured: true,
        createdAt: HUB_GENERATED_AT,
        updatedAt: HUB_GENERATED_AT,
        lastSeenAt: '2026-12-19T11:59:00.000Z',
      },
    ],
    clients: [
      {
        sid: 'sess-alice',
        transport: 'local',
        kind: 'device',
        deviceId: 'device-alice',
        deviceLabel: 'Enrolled Alice',
        deviceClass: 'desktop',
        connectedAt: '2026-12-19T11:50:00.000Z',
        lastSeenAt: '2026-12-19T11:59:58.000Z',
        idleMs: 2_000,
        requests: 1,
        requestsTotal: 14,
        bytesIn: 2_048,
        bytesOut: 1_024,
        holdPhone: true,
      },
      {
        sid: 'sess-bob',
        transport: 'relay',
        kind: 'device',
        deviceId: 'device-bob',
        deviceLabel: 'Bob Desktop',
        deviceClass: 'desktop',
        connectedAt: '2026-12-19T11:55:00.000Z',
        lastSeenAt: '2026-12-19T11:59:57.000Z',
        idleMs: 3_000,
        requests: 2,
        requestsTotal: 5,
        bytesIn: 512,
        bytesOut: 256,
        holdPhone: false,
      },
      {
        sid: 'sess-enroll',
        transport: 'relay',
        kind: 'enroll',
        deviceClass: 'mobile',
        connectedAt: '2026-12-19T11:59:00.000Z',
        lastSeenAt: '2026-12-19T11:59:59.000Z',
        idleMs: 1_000,
        requests: 0,
        holdPhone: false,
      },
      {
        sid: 'sess-adapter',
        transport: 'local',
        kind: 'adapter',
        adapterId: 'adapter-1',
        harnessId: 'harness-id-1',
        connectedAt: '2026-12-19T11:00:00.000Z',
        lastSeenAt: '2026-12-19T11:59:59.000Z',
        idleMs: 1_000,
        requests: 0,
        holdPhone: false,
      },
    ],
    devices: [
      {
        id: 'device-alice',
        label: 'Enrolled Alice',
        alias: 'Alice',
        fingerprint: 'fp-a',
        createdAt: HUB_GENERATED_AT,
        lastSeenAt: '2026-12-19T11:40:00.000Z',
        transport: 'local',
        deviceClass: 'desktop',
        liveSessions: 1,
      },
      {
        id: 'device-bob',
        label: 'Bob Desktop',
        fingerprint: 'fp-b',
        createdAt: HUB_GENERATED_AT,
        lastSeenAt: '2026-12-19T11:30:00.000Z',
        transport: 'relay',
        deviceClass: 'desktop',
        liveSessions: 1,
      },
      {
        id: 'device-dave',
        label: 'Dave Tablet',
        alias: 'Dave',
        fingerprint: 'fp-d',
        createdAt: HUB_GENERATED_AT,
        lastSeenAt: '2026-12-19T11:20:00.000Z',
        transport: 'local',
        deviceClass: 'mobile',
        liveSessions: 0,
      },
      {
        id: 'device-carol',
        label: 'Carol Phone',
        fingerprint: 'fp-c',
        createdAt: HUB_GENERATED_AT,
        lastSeenAt: '2026-12-18T12:00:00.000Z',
        transport: 'relay',
        deviceClass: 'mobile',
        liveSessions: 0,
        revokedAt: '2026-12-18T12:00:00.000Z',
      },
    ],
    traffic: { enabled: true },
  }
}

function writeLiveRuntime(root: string, localUrl?: string): void {
  const now = new Date().toISOString()
  const parsed = localUrl ? new URL(localUrl) : undefined
  writeRuntimeState(
    {
      schema: 1,
      state: 'running',
      pid: process.pid,
      startedAt: now,
      updatedAt: now,
      version: '1.2.3',
      mode: 'local',
      configDir: process.env.CLARA_CONFIG_DIR ?? '',
      dataDir: process.env.CLARA_DATA_DIR ?? '',
      ...(parsed
        ? {
            local: {
              host: parsed.hostname,
              port: Number(parsed.port),
              url: localUrl ?? '',
              wsUrl: `ws://${parsed.host}/ws`,
            },
          }
        : {}),
    },
    join(root, 'runtime.json')
  )
}

function writeBridgeHandoff(root: string, url: string, token = 'bridge-token'): void {
  mkdirSync(join(root, 'data'), { recursive: true })
  const parsed = new URL(url)
  writeClientStatusHandoff(
    {
      schema: 1,
      pid: process.pid,
      host: '127.0.0.1',
      port: Number(parsed.port),
      url,
      token,
      startedAt: new Date().toISOString(),
    },
    clientStatusFile()
  )
}

async function startFakeHub(
  handler: (url: string | undefined, res: ServerResponse) => void
): Promise<{
  base: string
  recorded: Array<{ method?: string; url?: string; authorization?: string }>
  close: () => Promise<void>
}> {
  const recorded: Array<{ method?: string; url?: string; authorization?: string }> = []
  const server = createServer((req, res) => {
    recorded.push({
      method: req.method,
      url: req.url,
      ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}),
    })
    handler(req.url, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    base,
    recorded,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

describe('status overview and full snapshot commands', () => {
  it('prints the compact overview and a complete schema-versioned snapshot when hub is down', async () => {
    isolateEnv()
    const captured = capture()
    try {
      expect(await runStatus([])).toBe(0)
      const human = captured.logs.join('\n')
      expect(human.split('\n')[0]).toContain('hub host · down')
      expect(human).toContain('SERVICES 0/4 running')
      expect(human).toContain('DEVICES 0/1 connected')
      expect(human).toContain('Drift: services (none) · devices (none) · adapters (none)')

      const snapshot = await jsonOutput(() => runStatus(['--json']), captured.logs)
      expect(snapshot.schemaVersion).toBe(1)
      expect(snapshot.role).toBe('unconfigured')
      expect(snapshot.generatedAt).toBeTruthy()
      expect(snapshot.hub).toMatchObject({
        name: 'hub',
        state: 'stopped',
        reachable: false,
        desired: true,
        expectedVersion: snapshot.version,
        drift: false,
      })
      expect(snapshot.clients).toMatchObject({ available: false, reason: 'hub_down' })
      expect(snapshot.services.map((row) => row.name)).toEqual([
        'hub',
        'engine',
        'lab',
        'panel',
        'web',
      ])
      expect(snapshot.services.every((row) => 'observed' in row && 'desired' in row)).toBe(true)
      expect(
        snapshot.services.filter((row) => row.name !== 'hub').every((row) => !row.desired)
      ).toBe(true)
      expect(snapshot.summary).toMatchObject({
        hub: { state: 'stopped', running: false },
        services: { running: 0, total: 4 },
        devices: { connected: 0, total: 1 },
        adapters: { running: 0, total: 0 },
        drift: { services: 0, devices: 0, adapters: 0, total: 0 },
      })
      expect(snapshot.devices[0]).toMatchObject({ observed: 'disconnected', drift: false })
      expect(Array.isArray(snapshot.hubs)).toBe(true)
      expect(Array.isArray(snapshot.pairedAdapters)).toBe(true)
      expect(snapshot.engineRunners).toBeTruthy()
      expect(Array.isArray(snapshot.consumers)).toBe(true)
      expect(snapshot.device).toBeTruthy()
      expect(snapshot.runnerControl).toBeTruthy()
    } finally {
      captured.restore()
    }
  })

  it('moves full service, device, and adapter tables to their status subcommands', async () => {
    isolateEnv()
    const captured = capture()
    try {
      const servicesJson = await jsonOutput(
        () => runServicesCommand(['status', '--json']),
        captured.logs
      )
      expect(servicesJson.services).toHaveLength(5)
      expect(servicesJson.summary.services.total).toBe(4)
      const scopedJson = await jsonOutput(
        () => runServicesCommand(['engine', 'status', '--json']),
        captured.logs
      )
      // Scoped JSON exposes the full snapshot, not just the selected row.
      expect(scopedJson.services).toHaveLength(5)

      captured.logs.length = 0
      expect(await runServicesCommand(['status'])).toBe(0)
      const servicesHuman = captured.logs.join('\n')
      for (const name of ['hub', 'engine', 'lab', 'panel', 'web']) {
        expect(servicesHuman).toContain(name)
      }
      expect(servicesHuman).toContain('STATE')
      expect(servicesHuman).toContain('ENDPOINT')
      expect(servicesHuman).toContain('VERSION')
      expect(servicesHuman).toContain('EXPECTED')
      expect(servicesHuman).toContain('stopped')

      const devicesJson = await jsonOutput(
        () => runDevicesCommand(['status', '--json']),
        captured.logs
      )
      expect(devicesJson.schemaVersion).toBe(1)
      expect(devicesJson.services).toHaveLength(5)
      expect(devicesJson.devices).toHaveLength(1)

      captured.logs.length = 0
      expect(await runDevicesCommand(['status'])).toBe(0)
      const devicesHuman = captured.logs.join('\n')
      expect(devicesHuman).toContain('DEVICE')
      expect(devicesHuman).toContain('CONNECTION')
      expect(devicesHuman).toContain('VERSION')
      expect(devicesHuman).toContain('EXPECTED')

      const adaptersJson = await jsonOutput(() => runAdapters(['status', '--json']), captured.logs)
      expect(adaptersJson.schemaVersion).toBe(1)
      expect(adaptersJson.services).toHaveLength(5)

      captured.logs.length = 0
      expect(await runAdapters(['status'])).toBe(0)
      const adaptersHuman = captured.logs.join('\n')
      expect(adaptersHuman).toContain('ADAPTER')
      expect(adaptersHuman).toContain('STATE')
      expect(adaptersHuman).toContain('DEVICE')
      expect(adaptersHuman).toContain('EXPECTED')
    } finally {
      captured.restore()
    }
  })

  it('dispatches services engine routing to the hub routing API', async () => {
    isolateEnv()
    const recorded: { method?: string; url?: string; auth?: string }[] = []
    const server = createServer((req, res) => {
      recorded.push({
        method: req.method,
        url: req.url,
        ...(req.headers.authorization ? { auth: req.headers.authorization } : {}),
      })
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ workspace: '/work', scopes: [] }))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const captured = capture()
    try {
      process.env.CLARA_API_URL = base
      process.env.CLARA_API_TOKEN = 'hub-token'
      expect(await runServicesCommand(['engine', 'routing', 'show', '--json'])).toBe(0)
      expect(JSON.parse(captured.logs.join('\n'))).toMatchObject({ workspace: '/work', scopes: [] })
      expect(recorded[0]).toMatchObject({
        method: 'GET',
        url: '/v1/routing',
        auth: 'Bearer hub-token',
      })
    } finally {
      captured.restore()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('routes the generic installer through registry install with updated help', async () => {
    const captured = capture()
    try {
      expect(await runInstallCommand(['--help'])).toBe(0)
      expect(captured.logs.join('\n')).toContain(
        'clara registry install [<registry>/]<provider>/<section>/<product>[@<version>]'
      )
      captured.logs.length = 0
      expect(await runRegistryCommand(['--help'])).toBe(0)
      expect(captured.logs.join('\n')).toContain('clara registry install')
      captured.logs.length = 0
      expect(await runRegistryCommand(['install', '--help'])).toBe(0)
      expect(captured.logs.join('\n')).toContain('clara registry install')
    } finally {
      captured.restore()
    }
  })
})

describe('hub-first status', () => {
  it('reads live clients and paired harnesses from hub /v1/status instead of the bridge', async () => {
    const root = isolateEnv()
    const fixture = hubStatusFixture()
    const hub = await startFakeHub((url, res) => {
      res.setHeader('content-type', 'application/json')
      if (url === '/v1/status') {
        res.end(JSON.stringify(fixture))
        return
      }
      res.statusCode = 500
      res.end(
        JSON.stringify({ error: { code: 'unexpected', message: 'bridge must not be called' } })
      )
    })
    const captured = capture()
    try {
      writeLiveRuntime(root)
      writeBridgeHandoff(root, hub.base)
      process.env.CLARA_API_URL = hub.base
      process.env.CLARA_API_TOKEN = 'hub-token'

      expect(await runStatus(['--json'])).toBe(0)
      const snapshot = JSON.parse(captured.logs.join('\n')) as FullStatusOutput
      expect(hub.recorded).toEqual([
        { method: 'GET', url: '/v1/status', authorization: 'Bearer hub-token' },
      ])
      expect(snapshot.clients).toMatchObject({
        schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
        generatedAt: HUB_GENERATED_AT,
        available: true,
        pairedDevices: 3,
        connectedDevices: 2,
        traffic: 'available',
      })
      if (!snapshot.clients.available) throw new Error('expected available clients')
      expect(snapshot.clients.clients.map((client) => client.sid)).toEqual([
        'sess-alice',
        'sess-bob',
      ])
      expect(snapshot.clients.clients[0]).toMatchObject({
        deviceId: 'device-alice',
        deviceLabel: 'Enrolled Alice',
        deviceAlias: 'Alice',
        transport: 'local',
        requests: 1,
        requestsTotal: 14,
        bytesIn: 2_048,
        bytesOut: 1_024,
      })
      expect(snapshot.clients.pairing).toEqual([
        expect.objectContaining({
          sid: 'sess-enroll',
          deviceClass: 'mobile',
          transport: 'relay',
          holdPhone: false,
        }),
      ])
      expect(snapshot.clients.devices.map((device) => [device.id, device.state])).toEqual([
        ['device-alice', 'online'],
        ['device-bob', 'online'],
        ['device-dave', 'offline'],
        ['device-carol', 'forgotten'],
      ])
      expect(snapshot.pairedAdapters).toEqual([
        {
          id: 'harness-remote-1',
          kind: 'opencode',
          label: 'OpenCode Studio',
          online: true,
          transport: 'relay',
          version: '0.2.0',
          host: {
            hostname: 'studio',
            platform: 'linux',
            arch: 'x64',
            installMethod: 'local',
          },
          lastSeenAt: Date.parse('2026-12-19T11:59:00.000Z'),
        },
      ])
      expect(snapshot.adapters.find((adapter) => adapter.kind === 'opencode')).toMatchObject({
        device: 'studio',
        runtime: 'remote (studio)',
        state: 'running',
        version: '0.2.0',
      })

      captured.logs.length = 0
      expect(await runStatus([])).toBe(0)
      const human = captured.logs.join('\n')
      expect(human).toContain('CLIENTS 2/3 connected')
      expect(human).toContain('Alice')
      expect(human).toContain('ADAPTERS 1/1 running')
      expect(hub.recorded).toHaveLength(2)
      expect(hub.recorded.every((request) => request.url === '/v1/status')).toBe(true)
    } finally {
      captured.restore()
      await hub.close()
    }
  })

  it('uses the live runtime endpoint and config-dir token for hub status', async () => {
    const root = isolateEnv()
    const fixture = hubStatusFixture()
    const hub = await startFakeHub((url, res) => {
      res.setHeader('content-type', 'application/json')
      if (url === '/v1/status') {
        res.end(JSON.stringify(fixture))
        return
      }
      res.statusCode = 404
      res.end(JSON.stringify({ error: { code: 'not_found', message: 'not found' } }))
    })
    const captured = capture()
    try {
      mkdirSync(process.env.CLARA_CONFIG_DIR ?? '', { recursive: true })
      writeFileSync(join(process.env.CLARA_CONFIG_DIR ?? '', 'api.token'), 'runtime-secret\n', {
        mode: 0o600,
      })
      writeLiveRuntime(root, hub.base)
      expect(await runStatus(['--json'])).toBe(0)
      expect(hub.recorded).toEqual([
        { method: 'GET', url: '/v1/status', authorization: 'Bearer runtime-secret' },
      ])
      const snapshot = JSON.parse(captured.logs.join('\n')) as FullStatusOutput
      expect(snapshot.clients).toMatchObject({
        available: true,
        pairedDevices: 3,
        connectedDevices: 2,
      })
    } finally {
      captured.restore()
      await hub.close()
    }
  })

  it.each([
    ['application error', 500],
    ['unauthorized', 401],
  ] as const)(
    'keeps status readable and clients unavailable when /v1/status returns %s',
    async (_label, statusCode) => {
      const root = isolateEnv()
      const hub = await startFakeHub((url, res) => {
        res.setHeader('content-type', 'application/json')
        if (url === '/v1/status') {
          res.statusCode = statusCode
          res.end(
            JSON.stringify({
              error: {
                code: statusCode === 401 ? 'unauthorized' : 'internal',
                message: 'status failed',
              },
            })
          )
          return
        }
        res.end(
          JSON.stringify({
            schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
            generatedAt: HUB_GENERATED_AT,
            activePairedDevices: 9,
            connectedPairedDevices: 9,
            traffic: 'available',
            clients: [],
            devices: [],
            pairing: [],
          })
        )
      })
      const captured = capture()
      try {
        writeLiveRuntime(root)
        writeBridgeHandoff(root, hub.base)
        process.env.CLARA_API_URL = hub.base
        process.env.CLARA_API_TOKEN = 'hub-token'

        expect(await runStatus(['--json'])).toBe(0)
        const snapshot = JSON.parse(captured.logs.join('\n')) as FullStatusOutput
        expect(snapshot.clients).toMatchObject({
          schemaVersion: CLIENT_STATUS_SCHEMA_VERSION,
          available: false,
          reason: 'unreachable',
        })
        expect(snapshot.clients).not.toHaveProperty('clients')
        expect(snapshot.clients).not.toHaveProperty('pairedDevices')
        expect(snapshot.services).toHaveLength(5)

        captured.logs.length = 0
        expect(await runStatus([])).toBe(0)
        const human = captured.logs.join('\n')
        expect(human).toContain('CLIENTS unavailable')
        expect(human).not.toContain('CLIENTS 0/')
        expect(human).toContain('SERVICES')
        expect(human).toContain('DEVICES')
        expect(hub.recorded.map((request) => request.url)).toEqual(['/v1/status', '/v1/status'])
      } finally {
        captured.restore()
        await hub.close()
      }
    }
  )

  it('reports clients unavailable when the resolved hub endpoint is unreachable', async () => {
    isolateEnv()
    process.env.CLARA_API_URL = 'http://127.0.0.1:1'
    process.env.CLARA_API_TOKEN = 'hub-token'
    const captured = capture()
    try {
      expect(await runStatus(['--json'])).toBe(0)
      const snapshot = JSON.parse(captured.logs.join('\n')) as FullStatusOutput
      expect(snapshot.clients).toMatchObject({ available: false, reason: 'unreachable' })
      expect(snapshot.clients).not.toHaveProperty('clients')
      expect(snapshot.services).toHaveLength(5)
    } finally {
      captured.restore()
    }
  })
})
