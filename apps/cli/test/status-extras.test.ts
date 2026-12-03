import { describe, expect, it } from 'vitest'
import type { PairedAdapterStatus } from '@clara/hub-server/status'
import type { RunnerSnapshot } from '@clara/runner'
import type { AdapterListEntry } from '../src/commands/adapters.ts'
import { adapterStatusRows, runnerStatusRows } from '../src/commands/status-extras.ts'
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

function report(runners: RunnerSnapshot[]): EngineRunnerReport {
  return { url: 'http://127.0.0.1:8789', reachable: true, runners }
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

  it('shows the runner state and workspace count for the adapter machine', () => {
    const paired = [pairedAdapter({ host: { hostname: 'hub', platform: 'linux', arch: 'x64' } })]
    const runnerRows = runnerStatusRows(
      report([
        runner({
          id: 'clara-runner-opencode-hub-123:a',
          runnerId: 'clara-runner-opencode-hub-123',
          workspace: '/work/a',
        }),
        runner({
          id: 'clara-runner-opencode-hub-123:b',
          runnerId: 'clara-runner-opencode-hub-123',
          workspace: '/work/b',
        }),
      ]),
      { running: false },
      paired,
      'hub'
    )
    const rows = adapterStatusRows([], paired, 'hub', 10_000, runnerRows)
    expect(rows[0]).toMatchObject({ runtime: 'host', runner: 'live', workspaces: 2 })
  })

  it('shows a stale runner and leaves a missing runner undefined', () => {
    const paired = [pairedAdapter({ host: { hostname: 'hub', platform: 'linux', arch: 'x64' } })]
    const stale = runnerStatusRows(
      report([runner({ live: false })]),
      { running: false },
      paired,
      'hub'
    )
    const rows = adapterStatusRows([], paired, 'hub', 10_000, stale)
    expect(rows[0]).toMatchObject({ runner: 'stale', workspaces: 1 })

    const none = adapterStatusRows([], paired, 'hub', 10_000, [])
    expect(none[0]?.runner).toBeUndefined()
    expect(none[0]?.workspaces).toBeUndefined()
  })

  it('adds the shared runner as a row in the adapter table', () => {
    const shared = runnerStatusRows(
      report([]),
      { running: true, pid: 42, workspace: '/workspace/clara', startedAt: 40_000 },
      [],
      'hub',
      '0.1.0',
      50_000
    )
    const rows = adapterStatusRows([], [], 'hub', 50_000, shared)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      key: 'shared',
      kind: 'shared',
      state: 'running',
      runner: 'running',
      workspaces: 1,
      pid: 42,
      version: '0.1.0',
    })
  })
})

describe('runnerStatusRows', () => {
  it('shows one row per registration with its platform and host scope', () => {
    const rows = runnerStatusRows(
      report([
        runner(),
        runner({
          id: 'clara-runner-opencode-studio-456',
          machine: 'studio',
          workspace: '/home/jet/doggyfood',
          platform: 'darwin-arm64',
          uptimeMs: 5_000,
        }),
      ]),
      { running: false },
      [],
      'hub'
    )
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({
      kind: 'opencode',
      runtime: 'host',
      platform: 'linux-x64',
      state: 'live',
      pid: 123,
      uptimeMs: 60_000,
    })
    expect(rows[1]).toMatchObject({
      workspace: '/home/jet/doggyfood',
      runtime: 'remote (studio)',
      platform: 'darwin-arm64',
      pid: 456,
      uptimeMs: 5_000,
    })
    expect(rows[2]).toMatchObject({ key: 'shared', kind: 'shared', state: 'stopped' })
  })

  it('groups per-workspace registrations from one runner process', () => {
    const rows = runnerStatusRows(
      report([
        runner({
          id: 'clara-runner-host-1234:aaaa',
          runnerId: 'clara-runner-host-1234',
          workspace: '/work/a',
          uptimeMs: 10_000,
        }),
        runner({
          id: 'clara-runner-host-1234:bbbb',
          runnerId: 'clara-runner-host-1234',
          workspace: '/work/b',
          uptimeMs: 10_000,
        }),
      ]),
      { running: false },
      [],
      'hub'
    )

    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      key: 'clara-runner-host-1234',
      workspace: '2 workspaces',
      workspaces: ['/work/a', '/work/b'],
      workspaceCount: 2,
      state: 'live',
      pid: 1234,
    })
  })

  it('correlates a legacy runner with its paired adapter', () => {
    const rows = runnerStatusRows(
      report([
        runner({
          id: 'clara-runner-opencode-97a04af9dfd9-502433',
          harness: 'clara-runner',
          machine: '97a04af9dfd9',
          platform: null,
          version: null,
          uptimeMs: 20_000,
        }),
      ]),
      { running: false },
      [
        pairedAdapter({
          version: '0.1.0-dev+290723b',
          host: {
            hostname: '97a04af9dfd9',
            platform: 'linux',
            arch: 'x64',
            container: 'docker',
          },
        }),
      ],
      'hub'
    )
    expect(rows[0]).toMatchObject({
      kind: 'opencode',
      platform: 'linux-x64',
      version: '0.1.0-dev+290723b',
      runtime: 'container (docker)',
      pid: 502433,
      uptimeMs: 20_000,
    })
  })

  it('falls back to the only online adapter for a legacy runner host', () => {
    const rows = runnerStatusRows(
      report([
        runner({
          id: 'clara-runner-opencode-container-1-502433',
          harness: 'clara-runner',
          machine: 'container-1',
          platform: null,
          version: null,
        }),
      ]),
      { running: false },
      [
        pairedAdapter({
          id: 'stopped',
          online: false,
          version: '0.1.0-dev+old',
          host: { hostname: 'falcon', platform: 'darwin', arch: 'arm64' },
        }),
        pairedAdapter({
          id: 'running',
          version: '0.1.0-dev+290723b',
          host: { platform: 'linux', arch: 'x64', container: 'docker' },
        }),
      ],
      'hub'
    )
    expect(rows[0]).toMatchObject({
      kind: 'opencode',
      platform: 'linux-x64',
      version: '0.1.0-dev+290723b',
      runtime: 'container (docker)',
    })
  })

  it('adds the local shared runner when it is not registered', () => {
    const rows = runnerStatusRows(
      report([]),
      {
        running: true,
        pid: 42,
        workspace: '/workspace/clara',
        startedAt: 40_000,
      },
      [],
      'hub',
      '0.1.0-cli',
      50_000
    )
    expect(rows).toEqual([
      {
        key: 'shared',
        kind: 'shared',
        workspace: '/workspace/clara',
        workspaces: ['/workspace/clara'],
        workspaceCount: 1,
        version: '0.1.0-cli',
        platform: `${process.platform}-${process.arch}`,
        runtime: 'host',
        state: 'running',
        pid: 42,
        uptimeMs: 10_000,
      },
    ])
  })

  it('labels a registered local shared runner instead of duplicating it', () => {
    const rows = runnerStatusRows(
      report([
        runner({
          id: 'clara-runner-clara-hub-42',
          harness: 'clara',
          machine: 'hub',
          version: '0.1.0-engine',
          uptimeMs: 30_000,
        }),
      ]),
      {
        running: true,
        pid: 42,
        workspace: '/workspace/clara',
        startedAt: 40_000,
      },
      [],
      'hub',
      '0.1.0-cli',
      50_000
    )
    expect(rows).toEqual([
      {
        key: 'shared',
        kind: 'shared',
        workspace: '/workspace/clara',
        workspaces: ['/workspace/clara'],
        workspaceCount: 1,
        version: '0.1.0-engine',
        platform: 'linux-x64',
        runtime: 'host',
        state: 'live',
        pid: 42,
        uptimeMs: 10_000,
      },
    ])
  })
})
