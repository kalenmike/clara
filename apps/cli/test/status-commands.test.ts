import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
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
] as const

function rememberEnv(): void {
  for (const name of touched) if (!original.has(name)) original.set(name, process.env[name])
}

function isolateEnv(): void {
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
