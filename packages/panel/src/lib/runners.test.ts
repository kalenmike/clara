import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraRunnerReport } from '@clara/api-contract'
import { configurePanelHubClient } from './hub-api.ts'
import {
  epochTime,
  fetchRunnerLogs,
  fetchRunnerStatus,
  runRunnerAction,
  runnerEngineState,
  runnerHubState,
  runnerWorkspacePaths,
  uniqueWorkspacePaths,
} from './runners.ts'

function report(): ClaraRunnerReport {
  return {
    engine: { url: 'http://127.0.0.1:8789', reachable: true, error: null },
    hub: {
      enabled: true,
      base: '/work/base',
      wanted: [{ path: '/work/base' }],
    },
    managers: { supervisorPid: 10, managerPid: null },
    device: {
      managed: {
        pid: 11,
        startedAt: 1_700_000_000_000,
        workspaces: ['/work/base'],
      },
      lock: {
        pid: 12,
        owner: 'hub',
        adapter: 'hub',
        startedAt: 1_700_000_000_000,
        heartbeatAt: 1_700_000_010_000,
      },
      consumers: [],
      desired: [{ path: '/work/base' }],
      disabled: ['/work/disabled'],
      log: '/data/runner.log',
    },
    runners: [],
  }
}

describe('runner helpers', () => {
  it('labels engine and hub states', () => {
    expect(runnerEngineState(report())).toEqual({ label: 'Reachable', tone: 'success' })
    expect(
      runnerEngineState({
        ...report(),
        engine: { url: 'http://127.0.0.1:8789', reachable: false, error: 'down' },
      })
    ).toEqual({ label: 'Unreachable', tone: 'warning' })
    expect(runnerHubState(report())).toEqual({ label: 'Enabled', tone: 'success' })
    expect(runnerHubState({ ...report(), hub: { ...report().hub, enabled: false } })).toEqual({
      label: 'Disabled',
      tone: 'neutral',
    })
  })

  it('deduplicates workspace paths and formats epoch times', () => {
    expect(runnerWorkspacePaths([{ path: '/a' }, { path: '/b' }])).toEqual(['/a', '/b'])
    expect(runnerWorkspacePaths(undefined)).toEqual([])
    expect(uniqueWorkspacePaths(['/a', '/b'], ['/b', '/c'])).toEqual(['/a', '/b', '/c'])
    expect(epochTime(undefined)).toBeUndefined()
    expect(epochTime(Number.NaN)).toBeUndefined()
    expect(epochTime(1_700_000_000_000)).toBe(new Date(1_700_000_000_000).toISOString())
  })
})

describe('runner requests', () => {
  afterEach(() => configurePanelHubClient(null))

  it('routes status, actions, and logs through the hub API', async () => {
    const requests: Array<{ method: string; path: string; body?: string }> = []
    const json = (value: unknown): Response =>
      new Response(JSON.stringify(value), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    configurePanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: async (input, init) => {
        const request = new Request(input, init)
        const url = new URL(request.url)
        requests.push({
          method: request.method,
          path: `${url.pathname}${url.search}`,
          ...(typeof init?.body === 'string' ? { body: init.body } : {}),
        })
        if (url.pathname.endsWith('/logs')) {
          return json({ path: '/data/runner.log', lines: ['started'], truncated: false })
        }
        return json(report())
      },
    })

    await expect(fetchRunnerStatus()).resolves.toMatchObject({ hub: { enabled: true } })
    await expect(fetchRunnerStatus({ workspace: '/work base' })).resolves.toMatchObject({
      hub: { enabled: true },
    })
    await expect(runRunnerAction('restart')).resolves.toMatchObject({ hub: { enabled: true } })
    await expect(runRunnerAction('stop', '/work/base')).resolves.toMatchObject({
      hub: { enabled: true },
    })
    await expect(fetchRunnerLogs(25)).resolves.toMatchObject({ lines: ['started'] })

    expect(requests.map((entry) => `${entry.method} ${entry.path}`)).toEqual([
      'GET /v1/runners',
      'GET /v1/runners?workspace=%2Fwork+base',
      'POST /v1/runners/restart',
      'POST /v1/runners/stop',
      'GET /v1/runners/logs?tail=25',
    ])
    expect(JSON.parse(requests[2]?.body ?? '{}')).toEqual({})
    expect(JSON.parse(requests[3]?.body ?? '{}')).toEqual({ workspace: '/work/base' })
  })
})
