import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  configurePanelHubClient,
  createPanelHubClient,
  getPanelHubClient,
  PANEL_MUTATION_HEADER,
} from './hub-api.ts'

type RecordedRequest = {
  method: string
  url: string
  headers: Headers
  credentials?: RequestCredentials
  body?: string
}

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

function recordingFetch(
  handler: (request: Request) => Response | Promise<Response> = () => json({})
): {
  fetch: typeof globalThis.fetch
  requests: RecordedRequest[]
} {
  const requests: RecordedRequest[] = []
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init)
    requests.push({
      method: request.method,
      url: request.url,
      headers: request.headers,
      ...(init?.credentials ? { credentials: init.credentials } : {}),
      ...(typeof init?.body === 'string' ? { body: init.body } : {}),
    })
    return handler(request)
  }
  return { fetch: fetch as typeof globalThis.fetch, requests }
}

afterEach(() => {
  configurePanelHubClient(null)
  vi.unstubAllGlobals()
})

describe('panel hub client', () => {
  it('sends GET reads without the mutation guard and mutations with it', async () => {
    const recorded = recordingFetch(() => json({ ok: true }))
    const client = createPanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: recorded.fetch,
    })

    await client.hub.status()
    await client.panelAuth.logout()

    expect(recorded.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'GET http://panel.test/v1/status',
      'DELETE http://panel.test/v1/panel-auth/login',
    ])
    expect(recorded.requests[0]?.headers.get(PANEL_MUTATION_HEADER)).toBeNull()
    expect(recorded.requests[1]?.headers.get(PANEL_MUTATION_HEADER)).toBe('1')
    expect(recorded.requests[1]?.credentials).toBe('same-origin')
    expect(recorded.requests[1]?.headers.get('x-clara-panel-session')).toBeNull()
  })

  it('reads the session token per request and attaches it when present', async () => {
    let token: string | null = null
    const recorded = recordingFetch(() => json({ workspace: '/work', scopes: [] }))
    const client = createPanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: recorded.fetch,
      getToken: () => token,
    })

    await client.hub.logs()
    token = 'fresh-session'
    await client.routing.update({ scopeType: 'workspace' })
    token = null
    await client.hub.status()

    expect(
      recorded.requests.map((request) => request.headers.get('x-clara-panel-session'))
    ).toEqual([null, 'fresh-session', null])
    expect(recorded.requests[1]?.headers.get(PANEL_MUTATION_HEADER)).toBe('1')
    expect(recorded.requests[1]?.headers.get('content-type')).toBe('application/json')
  })

  it('defaults the served panel to same-origin fetch and its page origin', async () => {
    const recorded = recordingFetch(() => json({ apiVersion: 21 }))
    vi.stubGlobal('fetch', recorded.fetch)
    vi.stubGlobal('window', { location: { origin: 'http://127.0.0.1:8790' } })

    configurePanelHubClient(null)
    await getPanelHubClient().hub.status()

    expect(recorded.requests[0]?.url).toBe('http://127.0.0.1:8790/v1/status')
    expect(recorded.requests[0]?.credentials).toBe('same-origin')
  })

  it('routes migrated device and harness pairing mutations through the hub API', async () => {
    const recorded = recordingFetch(() => json({ ok: true }))
    const client = createPanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: recorded.fetch,
    })
    const pairingInput = {
      kind: 'opencode',
      method: 'local' as const,
      transport: 'local' as const,
      registryId: 'official',
    }

    await client.devices.createPairing({ localOnly: true })
    await client.devices.cancelPairing({ pairingId: 'pairing-1' })
    await client.devices.setAlias({ id: 'device-1', alias: 'Desk phone' })
    await client.devices.revoke({ id: 'device-1' })
    await client.devices.purge({ id: 'device-1' })
    await client.harness.pairing.create(pairingInput)
    await client.harness.pairing.cancel({ id: 'pairing-1' })

    expect(recorded.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'POST http://panel.test/v1/devices/pairings',
      'DELETE http://panel.test/v1/devices/pairings/pairing-1',
      'PATCH http://panel.test/v1/devices/device-1',
      'DELETE http://panel.test/v1/devices/device-1',
      'POST http://panel.test/v1/devices/device-1/purge',
      'POST http://panel.test/v1/harness/pairings',
      'DELETE http://panel.test/v1/harness/pairings/pairing-1',
    ])
    expect(recorded.requests.map((request) => request.headers.get(PANEL_MUTATION_HEADER))).toEqual([
      '1',
      '1',
      '1',
      '1',
      '1',
      '1',
      '1',
    ])
    expect(recorded.requests[0]?.body).toBe(JSON.stringify({ localOnly: true }))
    expect(recorded.requests[2]?.body).toBe(JSON.stringify({ alias: 'Desk phone' }))
    expect(recorded.requests[5]?.body).toBe(JSON.stringify(pairingInput))
  })

  it('routes migrated panel host controls through the hub API', async () => {
    const recorded = recordingFetch(() => json({}))
    const client = createPanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: recorded.fetch,
    })

    await client.harness.test({ id: 'harness/1' })
    await client.harness.update({ id: 'harness/1' })
    await client.harness.setOfflineAlerts({ id: 'harness/1', enabled: false })
    await client.harness.forget({ id: 'harness/1' })
    await client.harness.remove({ id: 'harness/1' })
    await client.install.info({ refresh: true })
    await client.install.targets()
    await client.install.startJob({
      kind: 'opencode',
      method: 'local',
      pairingCode: 'code',
    })
    await client.install.job({ id: 'job/1' })
    await client.install.cancelJob({ id: 'job/1' })
    await client.sshLinks.list()
    await client.sshLinks.open({ id: 'link/1' })
    await client.sshLinks.close({ id: 'link/1' })
    await client.sshLinks.refresh({ id: 'link/1' })
    await client.sshLinks.startAdapter({ id: 'link/1', harnessId: 'harness/1' })
    await client.sshLinks.stopAdapter({ id: 'link/1', harnessId: 'harness/1' })
    await client.sshLinks.remove({ id: 'link/1' })
    await client.sshLinks.logs({
      id: 'link/1',
      source: 'adapter',
      harnessId: 'harness/1',
      limit: 10,
    })
    await client.orchestration.get()
    await client.orchestration.update({ enabled: true })
    await client.services.list()
    await client.services.action({ name: 'engine', action: 'restart' })
    await client.services.logs({ name: 'engine', tail: 50 })
    await client.interfaces.list()
    await client.interfaces.mutate({ kind: 'desktop', action: 'install', registryId: 'official' })
    await client.interfaces.mutate({ kind: 'tui', action: 'uninstall', purge: true })
    await client.runners.status({ workspace: '/work' })
    await client.runners.action({ action: 'stop', workspace: '/work' })
    await client.runners.logs({ tail: 25 })

    expect(recorded.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'POST http://panel.test/v1/harnesses/harness%2F1/test',
      'POST http://panel.test/v1/harnesses/harness%2F1/update',
      'POST http://panel.test/v1/harnesses/harness%2F1/offline-alerts',
      'POST http://panel.test/v1/harnesses/harness%2F1/forget',
      'DELETE http://panel.test/v1/harnesses/harness%2F1',
      'GET http://panel.test/v1/install?refresh=true',
      'GET http://panel.test/v1/install/targets',
      'POST http://panel.test/v1/install/jobs',
      'GET http://panel.test/v1/install/jobs/job%2F1',
      'DELETE http://panel.test/v1/install/jobs/job%2F1',
      'GET http://panel.test/v1/ssh-links',
      'POST http://panel.test/v1/ssh-links/link%2F1/open',
      'POST http://panel.test/v1/ssh-links/link%2F1/close',
      'POST http://panel.test/v1/ssh-links/link%2F1/refresh',
      'POST http://panel.test/v1/ssh-links/link%2F1/adapters/harness%2F1/start',
      'POST http://panel.test/v1/ssh-links/link%2F1/adapters/harness%2F1/stop',
      'DELETE http://panel.test/v1/ssh-links/link%2F1',
      'GET http://panel.test/v1/ssh-links/link%2F1/logs?source=adapter&harnessId=harness%2F1&limit=10',
      'GET http://panel.test/v1/orchestration',
      'PUT http://panel.test/v1/orchestration',
      'GET http://panel.test/v1/services',
      'POST http://panel.test/v1/services/engine/restart',
      'GET http://panel.test/v1/services/engine/logs?tail=50',
      'GET http://panel.test/v1/interfaces',
      'POST http://panel.test/v1/interfaces/desktop/install',
      'POST http://panel.test/v1/interfaces/tui/uninstall',
      'GET http://panel.test/v1/runners?workspace=%2Fwork',
      'POST http://panel.test/v1/runners/stop',
      'GET http://panel.test/v1/runners/logs?tail=25',
    ])
    expect(recorded.requests[1]?.headers.get(PANEL_MUTATION_HEADER)).toBe('1')
    expect(recorded.requests[2]?.body).toBe(JSON.stringify({ enabled: false }))
    expect(recorded.requests[19]?.body).toBe(JSON.stringify({ enabled: true }))
    expect(recorded.requests[24]?.body).toBe(JSON.stringify({ registryId: 'official' }))
    expect(recorded.requests[25]?.body).toBe(JSON.stringify({ purge: true }))
    expect(recorded.requests[27]?.body).toBe(JSON.stringify({ workspace: '/work' }))
  })

  it('installs a configured client and resets to the served default', async () => {
    const configured = recordingFetch(() => json({ generatedAt: 'now', events: [] }))
    configurePanelHubClient({ baseUrl: 'http://clara.api', fetch: configured.fetch })
    await getPanelHubClient().hub.logs()
    expect(configured.requests[0]?.url).toBe('http://clara.api/v1/logs')

    const served = recordingFetch(() => json({ apiVersion: 21 }))
    vi.stubGlobal('fetch', served.fetch)
    configurePanelHubClient(null)
    await getPanelHubClient().hub.status()
    expect(served.requests[0]?.url.endsWith('/v1/status')).toBe(true)
  })
})
