import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PairedAdapterStatus } from '@clara/hub-server/status'
import {
  deviceLockPath,
  deviceLogPath,
  writeConsumer,
  writeDisabled,
  writeManagedRunner,
  type RunnerConsumer,
  type RunnerSnapshot,
} from '@clara/runner'
import type { AdapterListEntry } from '../src/commands/adapters.ts'
import {
  adapterStatusRows,
  deviceStatusRows,
  printStatusExtras,
  statusDeviceJson,
  type LocalDeviceStatus,
} from '../src/commands/status-extras.ts'
import { resolvePaths } from '../src/paths.ts'
import { writeHubRunnerControl } from '../src/runner/hub-control.ts'
import type { EngineRunnerReport } from '../src/state/runner.ts'

function localAdapter(overrides: Partial<AdapterListEntry> = {}): AdapterListEntry {
  return {
    kind: 'opencode',
    version: '0.1.0',
    platform: 'linux-x64',
    installedAt: '2026-01-01T00:00:00.000Z',
    state: 'running',
    ...overrides,
  }
}

function pairedAdapter(overrides: Partial<PairedAdapterStatus> = {}): PairedAdapterStatus {
  return {
    id: 'paired',
    kind: 'opencode',
    label: 'OpenCode',
    online: true,
    transport: 'local',
    ...overrides,
  }
}

function runner(overrides: Partial<RunnerSnapshot> = {}): RunnerSnapshot {
  const id = overrides.id ?? 'clara-runner-opencode-hub-123'
  return {
    id,
    runnerId: overrides.runnerId ?? id,
    harness: 'opencode',
    machine: 'hub',
    workspace: '/workspace/clara',
    platform: 'linux-x64',
    version: '0.1.0',
    labels: [],
    capabilities: ['script'],
    ageMs: 1_000,
    uptimeMs: 60_000,
    live: true,
    ...overrides,
  }
}

function consumer(overrides: Partial<RunnerConsumer> = {}): RunnerConsumer {
  return {
    id: 'adapter:opencode:123',
    kind: 'adapter',
    name: 'opencode',
    pid: 123,
    machine: 'hub',
    workspaces: [],
    labels: [],
    capabilities: ['script'],
    updatedAt: 1_000,
    ...overrides,
  }
}

function localDevice(overrides: Partial<LocalDeviceStatus> = {}): LocalDeviceStatus {
  return {
    host: 'hub',
    consumers: [],
    hubEnabled: false,
    engineReachable: true,
    ...overrides,
  }
}

function report(runners: RunnerSnapshot[], reachable = true): EngineRunnerReport {
  return { url: 'http://127.0.0.1:8789', reachable, runners }
}

function liveAdapter(pid: number, startedAt: number): AdapterListEntry['live'] {
  return {
    pid,
    startedAt,
    updatedAt: startedAt,
    harnessId: 'harness',
    hub: {
      url: 'ws://127.0.0.1:8788/ws',
      status: 'authenticated',
      connected: true,
      authenticated: true,
    },
    harness: { url: 'http://127.0.0.1:4096', reachable: true },
  }
}

function captureLog(run: () => void): string {
  const lines: string[] = []
  const original = console.log
  console.log = (...parts: unknown[]) => lines.push(parts.map(String).join(' '))
  try {
    run()
  } finally {
    console.log = original
  }
  return lines.join('\n')
}

describe('adapterStatusRows', () => {
  it('shows a paired adapter on another host and keeps local installs', () => {
    const rows = adapterStatusRows(
      [localAdapter()],
      [
        pairedAdapter({
          id: 'remote',
          host: { hostname: 'studio', platform: 'darwin', arch: 'arm64' },
        }),
      ],
      'hub'
    )
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      kind: 'opencode',
      platform: 'linux-x64',
      runtime: 'host',
      state: 'running',
    })
    expect(rows[1]).toMatchObject({
      key: 'remote',
      kind: 'opencode',
      platform: 'darwin-arm64',
      runtime: 'remote (studio)',
    })
  })

  it('does not repeat a local adapter already paired from this host', () => {
    const rows = adapterStatusRows(
      [localAdapter()],
      [pairedAdapter({ host: { hostname: 'hub', platform: 'linux', arch: 'x64' } })],
      'hub'
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      key: 'paired',
      platform: 'linux-x64',
      runtime: 'host',
    })
  })

  it('marks a container adapter and an offline pairing', () => {
    const rows = adapterStatusRows(
      [],
      [
        pairedAdapter({
          online: false,
          host: { hostname: 'studio', container: 'docker' },
        }),
      ],
      'hub'
    )
    expect(rows[0]).toMatchObject({
      runtime: 'container (docker)',
      state: 'stopped',
      platform: '-',
    })
  })

  it('reports a local adapter pid and uptime', () => {
    const rows = adapterStatusRows(
      [localAdapter({ live: liveAdapter(123, 4_000) })],
      [],
      'hub',
      10_000
    )
    expect(rows[0]).toMatchObject({ pid: 123, uptimeMs: 6_000 })
  })

  it('has no runner or workspace fields and keeps the version marker', () => {
    const rows = adapterStatusRows(
      [],
      [
        pairedAdapter({
          id: 'studio',
          version: '0.1.0',
          host: { hostname: 'studio', platform: 'linux', arch: 'x64' },
        }),
      ],
      'hub'
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).not.toHaveProperty('runner')
    expect(rows[0]).not.toHaveProperty('workspaces')

    const original = process.env.CLARA_VERSION
    process.env.CLARA_VERSION = '9.9.9'
    try {
      const output = captureLog(() =>
        printStatusExtras(
          [],
          [
            pairedAdapter({
              id: 'studio',
              version: '0.1.0',
              host: { hostname: 'studio', platform: 'linux', arch: 'x64' },
            }),
          ],
          report([]),
          localDevice()
        )
      )
      expect(output).toContain('0.1.0*')
    } finally {
      if (original === undefined) delete process.env.CLARA_VERSION
      else process.env.CLARA_VERSION = original
    }
  })
})

describe('deviceStatusRows', () => {
  it('merges the hub and an adapter on the same host into one device row', () => {
    const rows = deviceStatusRows(
      report([runner()]),
      [pairedAdapter({ host: { hostname: 'hub', platform: 'linux', arch: 'x64' } })],
      localDevice({
        managed: { pid: 42, startedAt: 40_000, workspaces: ['/workspace/clara'] },
      }),
      50_000
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      device: 'hub',
      runtime: 'host',
      runner: 'live',
      workspaces: 1,
      version: '0.1.0',
      platform: 'linux-x64',
      pid: 42,
      uptimeMs: 10_000,
    })
  })

  it('shows a live local managed child with its pid, uptime, and workspaces', () => {
    const rows = deviceStatusRows(
      report([]),
      [],
      localDevice({
        managed: { pid: 77, startedAt: 10_000, workspaces: ['/work/a', '/work/b'] },
      }),
      20_000
    )
    expect(rows[0]).toMatchObject({
      device: 'hub',
      runner: 'live',
      workspaces: 2,
      pid: 77,
      uptimeMs: 10_000,
    })
  })

  it('shows a stopped local device when the hub consumer is active', () => {
    const rows = deviceStatusRows(
      report([runner({ live: false })]),
      [],
      localDevice({ hubEnabled: true, engineReachable: true }),
      10_000
    )
    expect(rows[0]).toMatchObject({ device: 'hub', runner: 'stopped' })
    expect(rows[0]?.workspaces).toBeUndefined()
    expect(rows[0]?.pid).toBeUndefined()
  })

  it('shows a stopped local device when an adapter consumer is live', () => {
    const rows = deviceStatusRows(report([]), [], localDevice({ consumers: [consumer()] }), 10_000)
    expect(rows[0]?.runner).toBe('stopped')
  })

  it('shows a dash for the local device with no runner and no consumer', () => {
    const stale = deviceStatusRows(report([runner({ live: false })]), [], localDevice(), 10_000)
    expect(stale[0]?.runner).toBeUndefined()
    expect(stale[0]?.workspaces).toBeUndefined()

    // The engine keeps a row live for 120s after the child exits; the pid file
    // is authoritative on the local device.
    const stillLive = deviceStatusRows(report([runner({ live: true })]), [], localDevice(), 10_000)
    expect(stillLive[0]?.runner).toBeUndefined()
  })

  it('shows live and stale remote devices', () => {
    const rows = deviceStatusRows(
      report([
        runner({
          id: 'clara-runner-opencode-studio-11',
          machine: 'studio',
          workspace: '/studio',
          platform: 'darwin-arm64',
          live: true,
        }),
        runner({
          id: 'clara-runner-opencode-falcon-22',
          machine: 'falcon',
          workspace: '/falcon',
          live: false,
        }),
      ]),
      [],
      localDevice(),
      10_000
    )
    const byDevice = new Map(rows.map((row) => [row.device, row]))
    expect(byDevice.get('studio')).toMatchObject({
      runtime: 'remote (studio)',
      runner: 'live',
      workspaces: 1,
      platform: 'darwin-arm64',
      pid: 11,
    })
    expect(byDevice.get('falcon')).toMatchObject({
      runtime: 'remote (falcon)',
      runner: 'stale',
      workspaces: 1,
      pid: 22,
    })
  })

  it('merges runner groups on one machine and prefers the live group', () => {
    const rows = deviceStatusRows(
      report([
        runner({
          id: 'clara-runner-opencode-studio-11',
          machine: 'studio',
          workspace: '/work/a',
          version: '0.1.0',
          live: false,
        }),
        runner({
          id: 'clara-runner-opencode-studio-22',
          machine: 'studio',
          workspace: '/work/b',
          version: '0.2.0',
          live: true,
        }),
      ]),
      [],
      localDevice(),
      10_000
    )
    const studio = rows.find((row) => row.device === 'studio')
    expect(studio).toMatchObject({
      runner: 'live',
      workspaces: 2,
      version: '0.2.0',
      pid: 22,
    })
  })

  it('keeps an online adapter without a runner as a stopped device', () => {
    const rows = deviceStatusRows(
      report([]),
      [
        pairedAdapter({
          id: 'studio',
          version: '0.2.0',
          host: { hostname: 'studio', platform: 'darwin', arch: 'arm64' },
        }),
      ],
      localDevice(),
      10_000
    )
    const studio = rows.find((row) => row.device === 'studio')
    expect(studio).toMatchObject({
      runtime: 'remote (studio)',
      runner: 'stopped',
      version: '0.2.0',
      platform: 'darwin-arm64',
    })
    expect(studio?.workspaces).toBeUndefined()
  })

  it('shows an offline adapter without a runner as a dash', () => {
    const rows = deviceStatusRows(
      report([]),
      [
        pairedAdapter({
          id: 'falcon',
          online: false,
          host: { hostname: 'falcon', platform: 'linux', arch: 'x64' },
        }),
      ],
      localDevice(),
      10_000
    )
    const falcon = rows.find((row) => row.device === 'falcon')
    expect(falcon?.runtime).toBe('remote (falcon)')
    expect(falcon?.runner).toBeUndefined()
    expect(falcon?.workspaces).toBeUndefined()
  })

  it('labels a container device and a plain remote device', () => {
    const rows = deviceStatusRows(
      report([
        runner({
          id: 'clara-runner-opencode-container-1-33',
          runnerId: 'clara-runner-opencode-container-1-33',
          harness: 'clara-runner',
          machine: 'container-1',
          workspace: '/work/container',
        }),
        runner({
          id: 'clara-runner-opencode-studio-44',
          machine: 'studio',
          workspace: '/work/studio',
        }),
      ]),
      [
        pairedAdapter({
          id: 'container',
          host: { hostname: 'container-1', container: 'docker', platform: 'linux', arch: 'x64' },
        }),
      ],
      localDevice(),
      10_000
    )
    const byDevice = new Map(rows.map((row) => [row.device, row]))
    expect(byDevice.get('container-1')?.runtime).toBe('container (docker)')
    expect(byDevice.get('studio')?.runtime).toBe('remote (studio)')
  })

  it('sorts rows by device name', () => {
    const rows = deviceStatusRows(
      report([
        runner({ id: 'clara-runner-opencode-studio-11', machine: 'studio' }),
        runner({ id: 'clara-runner-opencode-alpha-22', machine: 'alpha' }),
      ]),
      [],
      localDevice(),
      10_000
    )
    expect(rows.map((row) => row.device)).toEqual(['alpha', 'hub', 'studio'])
  })
})

describe('statusDeviceJson', () => {
  it('reports devices, consumers, device state, and hub control', () => {
    const root = mkdtempSync(join(tmpdir(), 'clara-status-json-'))
    try {
      const env = {
        CLARA_CONFIG_DIR: join(root, 'config'),
        CLARA_DATA_DIR: join(root, 'data'),
        CLARA_CACHE_DIR: join(root, 'cache'),
      }
      const paths = resolvePaths(env)
      const managed = { pid: 4242, startedAt: 1_000, workspaces: ['/work/a'] }
      writeManagedRunner(env, managed)
      writeDisabled(env, ['/work/off'])
      writeHubRunnerControl(paths, { enabled: false, workspaces: [] }, env)
      writeConsumer(env, consumer({ pid: process.pid, updatedAt: Date.now(), workspaces: [] }))
      writeFileSync(
        deviceLockPath(env),
        JSON.stringify({
          pid: process.pid,
          owner: 'device-manager',
          adapter: 'device',
          startedAt: 1_000,
          heartbeatAt: 2_000,
        })
      )

      const json = statusDeviceJson(report([]), [], localDevice({ managed }), paths, env)

      expect(json.devices).toHaveLength(1)
      expect(json.devices[0]).toMatchObject({
        device: 'hub',
        runner: 'live',
        workspaces: 1,
        pid: 4242,
      })
      expect(json.consumers).toHaveLength(1)
      expect(json.consumers[0]).toMatchObject({ id: 'adapter:opencode:123', pid: process.pid })
      expect(json.device.managed).toEqual(managed)
      expect(json.device.lock).toMatchObject({
        pid: process.pid,
        owner: 'device-manager',
        adapter: 'device',
      })
      expect(json.device.disabled).toEqual(['/work/off'])
      expect(json.device.log).toBe(deviceLogPath(env))
      expect(json.hub.enabled).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('printStatusExtras', () => {
  it('prints devices before adapters and no shared row', () => {
    const output = captureLog(() =>
      printStatusExtras(
        [],
        [pairedAdapter({ host: { hostname: 'studio', platform: 'linux', arch: 'x64' } })],
        report([]),
        localDevice()
      )
    )
    expect(output).toContain('DEVICE')
    expect(output).toContain('ADAPTER')
    expect(output.indexOf('DEVICE')).toBeLessThan(output.indexOf('ADAPTER'))
    expect(output).not.toMatch(/\bshared\b/)
  })

  it('explains when the engine is unreachable', () => {
    const output = captureLog(() =>
      printStatusExtras([], [], report([], false), localDevice({ engineReachable: false }))
    )
    expect(output).toContain('runner registrations could not be read')
  })
})
