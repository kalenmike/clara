import { afterEach, describe, expect, it } from 'vitest'
import type { ClaraServiceSnapshot, ClaraServicesResponse } from '@clara/api-contract'
import { configurePanelHubClient } from './hub-api.ts'
import {
  fetchServiceLogs,
  fetchServices,
  runServiceAction,
  serviceActions,
  serviceDesiredMismatch,
  serviceLabel,
  serviceOpenUrl,
  serviceProtocolLabel,
  serviceRows,
  serviceStateLabel,
  serviceStateTone,
  serviceVersionLabel,
} from './services.ts'

function service(
  name: ClaraServiceSnapshot['name'],
  overrides: Partial<ClaraServiceSnapshot> = {}
): ClaraServiceSnapshot {
  return {
    name,
    desired: name === 'hub',
    observed: 'running',
    state: 'running',
    reachable: true,
    url: `http://127.0.0.1:${name === 'hub' ? 8788 : 8790}`,
    port: name === 'hub' ? 8788 : 8790,
    pid: 100,
    uptimeMs: 65_000,
    restarts: 0,
    managed: true,
    version: '1.2.3',
    ...overrides,
  }
}

function response(): ClaraServicesResponse {
  return {
    schemaVersion: 1,
    generatedAt: '2026-12-20T00:00:00.000Z',
    version: '1.2.3',
    role: 'hub',
    hub: service('hub'),
    services: [
      service('web', { desired: false, state: 'stopped', observed: 'stopped' }),
      service('engine'),
      service('hub'),
      service('lab'),
      service('panel'),
      service('voice'),
    ],
  }
}

describe('service helpers', () => {
  it('orders the six services and always uses the dedicated hub row', () => {
    const payload = response()
    payload.hub = service('hub', { pid: 42 })
    const rows = serviceRows(payload)
    expect(rows.map((entry) => entry.name)).toEqual([
      'hub',
      'engine',
      'lab',
      'panel',
      'web',
      'voice',
    ])
    expect(rows[0]?.pid).toBe(42)
  })

  it('labels states and tones and exposes open links only for browser surfaces', () => {
    expect(serviceLabel('hub')).toBe('Hub')
    expect(serviceLabel('engine')).toBe('Engine')
    expect(serviceLabel('voice')).toBe('Voice')
    expect(serviceStateLabel('running')).toBe('Running')
    expect(serviceStateLabel('starting')).toBe('Starting')
    expect(serviceStateLabel('stopped')).toBe('Stopped')
    expect(serviceStateLabel('degraded')).toBe('Degraded')
    expect(serviceStateLabel('failed')).toBe('Failed')
    expect(serviceStateTone('failed')).toBe('danger')
    expect(serviceStateTone('degraded')).toBe('warning')
    expect(serviceStateTone('running')).toBe('success')

    expect(serviceOpenUrl(service('panel', { url: 'http://127.0.0.1:8790' }))).toBe(
      'http://127.0.0.1:8790'
    )
    expect(serviceOpenUrl(service('lab', { url: 'http://127.0.0.1:8791' }))).toBe(
      'http://127.0.0.1:8791'
    )
    expect(serviceOpenUrl(service('engine'))).toBeUndefined()
    expect(serviceOpenUrl(service('hub'))).toBeUndefined()
    expect(serviceOpenUrl(service('web', { url: 'ws://127.0.0.1:8793' }))).toBeUndefined()
  })

  it('formats version and protocol with expected drift', () => {
    expect(
      serviceVersionLabel(
        service('engine', {
          actualVersion: '1.2.3',
          expectedVersion: '1.3.0',
          drift: true,
        })
      )
    ).toBe('v1.2.3 · expected v1.3.0')
    expect(serviceVersionLabel(service('engine', { version: undefined }))).toBe('version unknown')
    expect(serviceProtocolLabel(service('engine', { protocol: 2, expectedProtocol: 2 }))).toBe(
      'protocol 2'
    )
    expect(serviceProtocolLabel(service('engine', { protocol: 1, expectedProtocol: 2 }))).toBe(
      'protocol 1 · expected 2'
    )
  })
})

describe('service requests', () => {
  afterEach(() => configurePanelHubClient(null))

  it('routes list, actions, and logs through the hub API', async () => {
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
          return json({
            name: 'engine',
            path: '/tmp/engine.log',
            lines: ['ready'],
            truncated: false,
          })
        }
        return json(response())
      },
    })

    await expect(fetchServices()).resolves.toMatchObject({ version: '1.2.3' })
    await expect(runServiceAction('engine', 'restart')).resolves.toMatchObject({
      role: 'hub',
    })
    await expect(fetchServiceLogs('engine', 50)).resolves.toMatchObject({ lines: ['ready'] })

    expect(requests.map((entry) => `${entry.method} ${entry.path}`)).toEqual([
      'GET /v1/services',
      'POST /v1/services/engine/restart',
      'GET /v1/services/engine/logs?tail=50',
    ])
  })
})

describe('serviceDesiredMismatch', () => {
  it('flags only a settled state that disagrees with the saved choice', () => {
    expect(serviceDesiredMismatch({ desired: true, state: 'running' })).toBe(false)
    expect(serviceDesiredMismatch({ desired: false, state: 'stopped' })).toBe(false)
    expect(serviceDesiredMismatch({ desired: true, state: 'starting' })).toBe(false)
    expect(serviceDesiredMismatch({ desired: true, state: 'failed' })).toBe(false)
    expect(serviceDesiredMismatch({ desired: true, state: 'stopped' })).toBe(true)
    expect(serviceDesiredMismatch({ desired: false, state: 'running' })).toBe(true)
  })
})

describe('serviceActions', () => {
  it('offers what a settled state allows and everything for an unsettled one', () => {
    expect(serviceActions('stopped')).toEqual(['start'])
    expect(serviceActions('running')).toEqual(['stop', 'restart'])
    expect(serviceActions('failed')).toEqual(['start', 'stop', 'restart'])
    expect(serviceActions('degraded')).toEqual(['start', 'stop', 'restart'])
  })
})
