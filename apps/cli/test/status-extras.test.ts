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
  return {
    id: 'runner',
    harness: 'opencode',
    machine: 'hub',
    workspace: '/workspace/clara',
    platform: 'linux-x64',
    version: '0.1.0',
    labels: [],
    capabilities: ['script'],
    ageMs: 1_000,
    live: true,
    ...overrides,
  }
}

function report(runners: RunnerSnapshot[]): EngineRunnerReport {
  return { url: 'http://127.0.0.1:8789', reachable: true, runners }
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
})

describe('runnerStatusRows', () => {
  it('shows one row per registration with its platform and host scope', () => {
    const rows = runnerStatusRows(
      report([
        runner(),
        runner({
          id: 'remote',
          machine: 'studio',
          workspace: '/home/jet/doggyfood',
          platform: 'darwin-arm64',
          ageMs: 5_000,
        }),
      ]),
      { running: false },
      'hub'
    )
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      kind: 'opencode',
      runtime: 'host',
      platform: 'linux-x64',
      state: 'live',
    })
    expect(rows[1]).toMatchObject({
      workspace: '/home/jet/doggyfood',
      runtime: 'remote (studio)',
      platform: 'darwin-arm64',
    })
  })

  it('adds the local shared runner when it is not registered', () => {
    const rows = runnerStatusRows(report([]), {
      running: true,
      pid: 42,
      workspace: '/workspace/clara',
    })
    expect(rows).toEqual([
      {
        key: 'local',
        kind: 'clara',
        workspace: '/workspace/clara',
        platform: `${process.platform}-${process.arch}`,
        runtime: 'host',
        state: 'running',
      },
    ])
  })

  it('does not duplicate a registered local shared runner', () => {
    const rows = runnerStatusRows(
      report([runner({ harness: 'clara' })]),
      { running: true, pid: 42, workspace: '/workspace/clara' },
      'hub'
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]?.key).toBe('runner')
  })
})
