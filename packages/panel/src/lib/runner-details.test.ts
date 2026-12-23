import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraRunnerReport } from '@clara/api-contract'
import type { PanelHarness } from '@clara/shared-types'
import type { HarnessDevice } from './harness-devices.ts'
import { configurePanelHubClient } from './hub-api.ts'
import {
  fetchRunnerDetails,
  fetchRunnerLogs,
  hubRunnerDetails,
  resumeWorkspaceCommand,
  runnerDetailsStatus,
  runnerSource,
  stopRunnerWorkspace,
} from './runner-details.ts'

function report(): ClaraRunnerReport {
  const runner = {
    runnerId: 'r',
    harness: 'script',
    workspace: '/work/base',
    platform: 'linux',
    version: '1',
    labels: [],
    capabilities: [],
    ageMs: 1,
    uptimeMs: null,
    live: true,
  }
  return {
    engine: { url: 'http://127.0.0.1:8789', reachable: true, error: null },
    hub: { enabled: true, base: '/work/base', wanted: [] },
    managers: { supervisorPid: 10, managerPid: null },
    device: {
      managed: { pid: 11, startedAt: 1_000, workspaces: ['/work/base'] },
      lock: { pid: 12, owner: 'uuid', adapter: 'hub', startedAt: 1, heartbeatAt: 2 },
      consumers: [],
      desired: [{ path: '/work/base' }],
      disabled: [],
      log: '/data/runner.log',
    },
    runners: [
      { ...runner, id: 'here', machine: 'goose' },
      { ...runner, id: 'there', machine: 'build-box' },
    ],
  }
}

function device(overrides: Partial<HarnessDevice> = {}): HarnessDevice {
  return {
    key: 'host:build-box:ssh',
    hostname: 'build-box',
    connectionType: 'ssh',
    harnesses: [{ id: 'a', kind: 'claude', online: true } as PanelHarness],
    forwards: [],
    status: 'online',
    ...overrides,
  }
}

describe('runner details', () => {
  afterEach(() => configurePanelHubClient(null))

  it('asks the hub on its own device and an online adapter elsewhere', () => {
    expect(runnerSource(device({ hub: { hostname: 'goose' } }))).toEqual({
      type: 'hub',
      hostname: 'goose',
    })
    expect(runnerSource(device())).toEqual({ type: 'adapter', id: 'a' })
    expect(runnerSource(device({ harnesses: [] }))).toBeUndefined()
  })

  it('keeps only this machine registrations and derives the card status', () => {
    const details = hubRunnerDetails(report(), 'goose')
    expect(details.runners.map((runner) => runner.id)).toEqual(['here'])
    expect(runnerDetailsStatus(details)).toEqual({
      state: 'running',
      enabled: true,
      pid: 11,
      startedAt: 1_000,
      workspaces: ['/work/base'],
      consumers: 0,
      owner: 'hub',
    })
    const idle = { ...details, device: { ...details.device, managed: null } }
    expect(runnerDetailsStatus(idle).state).toBe('idle')
    expect(runnerDetailsStatus({ ...idle, hub: { ...report().hub, enabled: false } }).state).toBe(
      'stopped'
    )
  })

  it('names the command that resumes a workspace', () => {
    expect(resumeWorkspaceCommand(device({ hub: {} }), '/w')).toBe(
      'clara runners start --workspace /w'
    )
    expect(resumeWorkspaceCommand(device(), '/w')).toBe(
      'clara-adapter-claude runner start --workspace /w'
    )
  })

  it('routes each source to its own API and never stops a whole runner', async () => {
    const requests: string[] = []
    configurePanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: async (input, init) => {
        const request = new Request(input, init)
        const url = new URL(request.url)
        requests.push(`${request.method} ${url.pathname}${url.search} ${await request.text()}`)
        return new Response(JSON.stringify(report()), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      },
    })
    for (const source of [{ type: 'hub' }, { type: 'adapter', id: 'a' }] as const) {
      await fetchRunnerDetails(source)
      await stopRunnerWorkspace(source, '/w')
      await fetchRunnerLogs(source)
    }
    expect(requests.map((entry) => entry.trim())).toEqual([
      'GET /v1/runners',
      'POST /v1/runners/stop {"workspace":"/w"}',
      'GET /v1/runners/logs?tail=200',
      'GET /v1/harnesses/a/runner/details',
      'POST /v1/harnesses/a/runner/workspaces/stop {"workspace":"/w"}',
      'GET /v1/harnesses/a/runner/logs?tail=200',
    ])
  })
})
