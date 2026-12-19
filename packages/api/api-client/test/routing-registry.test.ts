import { describe, expect, it } from 'vitest'
import { createClaraClient } from '../src/index.ts'

type Recorded = {
  method: string
  url: string
  headers: Headers
  body?: string
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function fakeFetch(handler: (request: Request) => Response | Promise<Response>): {
  fetch: typeof globalThis.fetch
  requests: Recorded[]
} {
  const requests: Recorded[] = []
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init)
    requests.push({
      method: request.method,
      url: request.url,
      headers: request.headers,
      ...(typeof init?.body === 'string' ? { body: init.body } : {}),
    })
    return handler(request)
  }
  return { fetch: fetch as typeof globalThis.fetch, requests }
}

describe('Clara API client routing and registry', () => {
  it('reads and updates engine routing defaults', async () => {
    const fake = fakeFetch(() => json({ workspace: '/work', scopes: [], warning: 'not loaded' }))
    const client = createClaraClient({
      fetch: fake.fetch,
      headers: { authorization: 'Bearer token' },
    })

    await expect(client.routing.get({ workspace: '/work' })).resolves.toMatchObject({
      workspace: '/work',
      scopes: [],
    })
    await client.routing.get()
    await client.routing.update({
      workspace: '/work',
      scopeType: 'workspace',
      adapter: 'opencode',
      provider: 'ollama',
      model: 'model',
    })
    await client.routing.catalog({ adapterId: 'opencode' })

    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/routing?workspace=%2Fwork')
    expect(fake.requests[0]?.headers.get('authorization')).toBe('Bearer token')
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/routing')
    expect(fake.requests[2]?.method).toBe('PUT')
    expect(JSON.parse(fake.requests[2]?.body ?? '{}')).toEqual({
      workspace: '/work',
      scopeType: 'workspace',
      adapter: 'opencode',
      provider: 'ollama',
      model: 'model',
    })
    expect(fake.requests[3]?.url).toBe('http://clara.api/v1/routing/catalog?adapterId=opencode')
  })

  it('manages registry sources and reads the verified catalog', async () => {
    const sources = {
      path: '/tmp/clara/config.json',
      provider: 'clara',
      checkedAt: '2026-01-01T00:00:00.000Z',
      sources: [],
    }
    const fake = fakeFetch((request) => {
      if (request.url.includes('/check')) return json({ source: { id: 'dev' } })
      if (request.url.includes('/registry/catalog')) {
        return json({
          provider: 'clara',
          checkedAt: '2026-01-01T00:00:00.000Z',
          packages: [],
          sources: [],
        })
      }
      if (request.method === 'GET' && request.url.endsWith('/dev')) {
        return json({ source: { id: 'dev' } })
      }
      return json(sources)
    })
    const client = createClaraClient({ fetch: fake.fetch })

    await client.registry.sources({ refresh: true })
    await client.registry.add({
      id: 'dev',
      url: 'http://127.0.0.1:8799/v1',
      priority: 1000,
      trusted: true,
    })
    await client.registry.source({ id: 'dev' })
    await client.registry.update({ id: 'dev', enabled: false })
    await client.registry.check({ id: 'dev' })
    await client.registry.remove({ id: 'dev' })
    await client.registry.catalog({ refresh: true })

    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/registry-sources?refresh=true')
    expect(fake.requests[1]?.method).toBe('POST')
    expect(JSON.parse(fake.requests[1]?.body ?? '{}')).toEqual({
      id: 'dev',
      url: 'http://127.0.0.1:8799/v1',
      priority: 1000,
      trusted: true,
    })
    expect(fake.requests[2]?.url).toBe('http://clara.api/v1/registry-sources/dev')
    expect(fake.requests[3]?.method).toBe('PATCH')
    expect(JSON.parse(fake.requests[3]?.body ?? '{}')).toEqual({ enabled: false })
    expect(fake.requests[4]?.method).toBe('POST')
    expect(fake.requests[4]?.url).toBe('http://clara.api/v1/registry-sources/dev/check')
    expect(fake.requests[5]?.method).toBe('DELETE')
    expect(fake.requests[6]?.url).toBe('http://clara.api/v1/registry/catalog?refresh=true')
  })
})
