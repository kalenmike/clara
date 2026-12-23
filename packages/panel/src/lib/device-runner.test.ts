import { afterEach, describe, expect, it } from 'vitest'
import type { PanelHarness } from '@clara/shared-types'
import {
  deviceRunnerTargets,
  deviceRunnerView,
  fetchDeviceRunner,
  runDeviceRunnerAction,
} from './device-runner.ts'
import type { HarnessDevice } from './harness-devices.ts'
import { configurePanelHubClient } from './hub-api.ts'

function harness(id: string, online = true): PanelHarness {
  return {
    id,
    harnessId: id,
    kind: 'opencode',
    label: 'OpenCode',
    transport: 'local',
    online,
    requiredProtocolVersion: 2,
    outdated: false,
    credentialConfigured: true,
    createdAt: '2026-12-06T00:00:00.000Z',
    updatedAt: '2026-12-06T00:00:00.000Z',
  }
}

function device(harnesses: PanelHarness[]): HarnessDevice {
  return {
    key: 'host:build-box:ssh',
    hostname: 'build-box',
    connectionType: 'ssh',
    harnesses,
    forwards: [],
    status: 'online',
  }
}

describe('device runner view', () => {
  it('targets only online adapters', () => {
    expect(
      deviceRunnerTargets(device([harness('a'), harness('b', false)])).map((h) => h.id)
    ).toEqual(['a'])
  })

  it('maps each runner state to a label and button action', () => {
    const live = device([harness('a')])
    const base = { enabled: true, workspaces: [] }
    expect(deviceRunnerView(live, undefined)).toMatchObject({ label: 'Checking…' })
    expect(deviceRunnerView(live, { ...base, state: 'running' })).toMatchObject({
      label: 'Running',
      action: 'stop',
    })
    expect(deviceRunnerView(live, { ...base, state: 'running', enabled: false })).toMatchObject({
      label: 'Shared',
      action: 'start',
    })
    expect(deviceRunnerView(live, { ...base, state: 'idle' })).toMatchObject({
      label: 'Idle',
      action: 'stop',
    })
    expect(deviceRunnerView(live, { ...base, state: 'stopped', enabled: false })).toMatchObject({
      label: 'Stopped',
      action: 'start',
    })
    const unsupported = deviceRunnerView(live, { ...base, state: 'unsupported', enabled: false })
    expect(unsupported.label).toBe('Unsupported')
    expect(unsupported.action).toBeUndefined()
  })

  it('reads an offline device without an action', () => {
    const view = deviceRunnerView(device([harness('a', false)]), undefined)
    expect(view).toMatchObject({ label: 'Offline' })
    expect(view.action).toBeUndefined()
    expect(view.hint).toContain('clara-adapter-opencode runner status')
  })
})

describe('device runner requests', () => {
  afterEach(() => configurePanelHubClient(null))

  it('reads through one adapter and fans actions out to every adapter', async () => {
    const requests: string[] = []
    configurePanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: async (input, init) => {
        const request = new Request(input, init)
        const url = new URL(request.url)
        requests.push(`${request.method} ${url.pathname}`)
        if (url.pathname === '/v1/harnesses/b/runner/stop') {
          return new Response(JSON.stringify({ error: { code: 'x', message: 'no' } }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          })
        }
        return new Response(JSON.stringify({ state: 'stopped', enabled: false, workspaces: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      },
    })

    await expect(fetchDeviceRunner('a')).resolves.toMatchObject({ state: 'stopped' })
    await expect(runDeviceRunnerAction(['a', 'b'], 'stop')).resolves.toMatchObject({
      state: 'stopped',
    })
    await expect(runDeviceRunnerAction(['b'], 'stop')).rejects.toThrow()
    expect(requests).toEqual([
      'GET /v1/harnesses/a/runner',
      'POST /v1/harnesses/a/runner/stop',
      'POST /v1/harnesses/b/runner/stop',
      'POST /v1/harnesses/b/runner/stop',
    ])
  })
})
