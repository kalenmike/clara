import { describe, expect, it } from 'vitest'
import {
  claraHubLogsSchema,
  claraHubStatusSchema,
  type ClaraHubLogs,
  type ClaraHubStatus,
} from '@clara/api-contract'
import { createApiApp } from '../src/api/app.ts'
import type { ApiDependencies } from '../src/api/context.ts'
import type { HarnessManager } from '../src/harness/manager.ts'

function sampleStatus(): ClaraHubStatus {
  return {
    apiVersion: 21,
    generatedAt: '2026-12-20T00:00:00.000Z',
    agent: {
      version: '0.1.0',
      protocol: 2,
      startedAt: '2026-12-20T00:00:00.000Z',
      uptimeMs: 1_000,
      pid: 42,
      node: 'v22.0.0',
      platform: 'linux',
      arch: 'x64',
      memoryRssBytes: 1_024,
      configPath: '/tmp/clara/server.json',
      configDir: '/tmp/clara',
      pairedDevices: 0,
      stopped: false,
      container: false,
    },
    config: {
      localHost: { value: '127.0.0.1', source: 'default' },
      localPort: { value: 8788, source: 'default' },
      relayUrl: { value: null, source: 'none' },
      relayRoom: { value: null, source: 'none' },
      pairingBaseUrl: { value: 'http://127.0.0.1:8788', source: 'default' },
      vapidSubject: { value: '', source: 'none' },
    },
    harness: {
      configured: false,
      paired: 0,
      online: 0,
      desired: true,
      effective: false,
    },
    harnesses: [],
    harnessPairings: [],
    local: {
      host: '127.0.0.1',
      port: 8788,
      url: 'ws://127.0.0.1:8788/ws',
      connections: 0,
      desired: true,
      active: true,
      effective: true,
    },
    relay: {
      configured: false,
      status: 'disabled',
      desired: false,
      effective: false,
      agentTokenConfigured: false,
    },
    clients: [],
    devices: [],
    push: {
      enabled: false,
      desired: false,
      effective: false,
      subscriptions: 0,
      failing: 0,
      vapidConfigured: false,
      storageAvailable: true,
    },
    controls: {
      stopped: false,
      features: [],
      monitoring: { enabled: false },
      sync: { enabled: true, intervalMs: 30_000 },
      orchestration: { desired: false, effective: false, state: 'stopped', url: '' },
    },
    storage: [],
    traffic: {
      enabled: false,
      windowMs: 60_000,
      warmup: true,
      totals: {
        bytesIn: 0,
        bytesOut: 0,
        framesIn: 0,
        framesOut: 0,
        requests: 0,
        sessionsOpened: 0,
        sessionsClosed: 0,
      },
      rate: {
        windowMs: 60_000,
        bytesInPerSecond: 0,
        bytesOutPerSecond: 0,
        requestsPerMinute: 0,
        errorsPerMinute: 0,
      },
      errors: {
        handshake: 0,
        crypto: 0,
        orphan: 0,
        dropped: 0,
        refused: 0,
        limited: 0,
        upstream: 0,
        expired: 0,
        misrouted: 0,
      },
      peak: { bytesIn: 0, bytesOut: 0, requests: 0, errors: 0 },
      series: [],
      byTransport: {
        local: { bytesIn: 0, bytesOut: 0, framesIn: 0, framesOut: 0, requests: 0 },
        relay: { bytesIn: 0, bytesOut: 0, framesIn: 0, framesOut: 0, requests: 0 },
      },
      spike: [],
    },
  }
}

function sampleLogs(): ClaraHubLogs {
  return {
    generatedAt: '2026-12-20T00:00:00.000Z',
    events: [
      {
        at: '2026-12-20T00:00:00.000Z',
        level: 'info',
        message: 'hub started',
      },
    ],
  }
}

function createTestApi(extra: Partial<ApiDependencies> = {}) {
  const deps: ApiDependencies = {
    harness: {
      configured: false,
      generation: 1,
      list: () => [],
      lastError: undefined,
    } as unknown as HarnessManager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    hubStatus: () => ({
      status: async () => sampleStatus(),
      logs: async () => sampleLogs(),
    }),
    log: () => undefined,
    ...extra,
  }
  return createApiApp(deps, { token: 'secret' })
}

function request(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers)
  if (!headers.has('authorization') && !headers.has('x-clara-agent')) {
    headers.set('authorization', 'Bearer secret')
  }
  return new Request(`http://clara.local${path}`, { ...init, headers })
}

describe('hub status and logs API', () => {
  it('returns a contract-valid status snapshot without panel auth or logs', async () => {
    const api = createTestApi()
    const response = await api.fetch(request('/v1/status'))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/json')
    const body = (await response.json()) as Record<string, unknown>
    expect(claraHubStatusSchema.parse(body)).toEqual(sampleStatus())
    expect(body.apiVersion).toBe(21)
    expect(body).not.toHaveProperty('auth')
    expect(body).not.toHaveProperty('events')
  })

  it('serves the hub log separately from the harness event stream', async () => {
    const api = createTestApi()
    const logs = await api.fetch(request('/v1/logs'))
    expect(logs.status).toBe(200)
    expect(logs.headers.get('content-type')).toContain('application/json')
    expect(logs.headers.get('content-type')).not.toContain('text/event-stream')
    expect(claraHubLogsSchema.parse(await logs.json())).toEqual(sampleLogs())

    const openapi = await api.fetch(request('/openapi.json'))
    expect(openapi.status).toBe(200)
    const document = (await openapi.json()) as { paths: Record<string, unknown> }
    expect(document.paths['/v1/logs']).toBeDefined()
    expect(document.paths['/v1/events']).toBeDefined()
  })

  it('works without a panel service and through bundled E2EE', async () => {
    const api = createTestApi()
    const status = await api.fetch(request('/v1/status', { headers: { 'x-clara-agent': '1' } }))
    expect(status.status).toBe(200)
    const logs = await api.fetch(request('/v1/logs', { headers: { 'x-clara-agent': '1' } }))
    expect(logs.status).toBe(200)
  })

  it('reports status and logs as unavailable without the hub status service', async () => {
    const api = createTestApi({ hubStatus: () => undefined })
    const status = await api.fetch(request('/v1/status'))
    expect(status.status).toBe(503)
    expect(await status.json()).toMatchObject({ error: { code: 'status_unavailable' } })
    const logs = await api.fetch(request('/v1/logs'))
    expect(logs.status).toBe(503)
    expect(await logs.json()).toMatchObject({ error: { code: 'logs_unavailable' } })
  })
})
