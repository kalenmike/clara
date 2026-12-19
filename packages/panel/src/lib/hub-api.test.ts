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
