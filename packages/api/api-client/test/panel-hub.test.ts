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

const user = { id: 'u1', username: 'admin', role: 'superadmin' }
const loginResult = {
  user,
  token: 'session-token',
  maxAgeSeconds: 43_200,
  remember: true,
}

describe('Clara API client panel auth and hub status', () => {
  it('reads panel auth status and logs in with request bodies and headers', async () => {
    const fake = fakeFetch((request) => {
      if (request.url.endsWith('/v1/panel-auth/status')) {
        return json({
          authenticated: false,
          setupRequired: true,
          setupTokenRequired: false,
          resetPending: false,
        })
      }
      if (request.url.endsWith('/v1/panel-auth/setup')) {
        return json(loginResult)
      }
      if (request.url.endsWith('/v1/panel-auth/password')) {
        return json({ ...loginResult, remember: false })
      }
      return json(loginResult)
    })
    const client = createClaraClient({
      fetch: fake.fetch,
      headers: { authorization: 'Bearer hub-token' },
    })

    await expect(client.panelAuth.status()).resolves.toEqual({
      authenticated: false,
      setupRequired: true,
      setupTokenRequired: false,
      resetPending: false,
    })
    await expect(
      client.panelAuth.login(
        { username: 'admin', password: 'secret', remember: true },
        { headers: { 'x-clara-panel-session': 'session-token' } }
      )
    ).resolves.toEqual(loginResult)
    await expect(
      client.panelAuth.setup({
        token: 'setup-token',
        username: 'admin',
        password: 'secret',
      })
    ).resolves.toEqual(loginResult)
    const changed = await client.panelAuth.changePassword({
      currentPassword: 'old-secret',
      newPassword: 'new-secret',
    })
    expect(changed.remember).toBe(false)

    expect(fake.requests[0]?.method).toBe('GET')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/panel-auth/status')
    expect(fake.requests[0]?.headers.get('authorization')).toBe('Bearer hub-token')

    expect(fake.requests[1]?.method).toBe('POST')
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/panel-auth/login')
    expect(JSON.parse(fake.requests[1]?.body ?? '{}')).toEqual({
      username: 'admin',
      password: 'secret',
      remember: true,
    })
    expect(fake.requests[1]?.headers.get('x-clara-panel-session')).toBe('session-token')
    expect(fake.requests[1]?.headers.get('authorization')).toBe('Bearer hub-token')

    expect(fake.requests[2]?.method).toBe('POST')
    expect(fake.requests[2]?.url).toBe('http://clara.api/v1/panel-auth/setup')
    expect(JSON.parse(fake.requests[2]?.body ?? '{}')).toEqual({
      token: 'setup-token',
      username: 'admin',
      password: 'secret',
    })

    expect(fake.requests[3]?.method).toBe('POST')
    expect(fake.requests[3]?.url).toBe('http://clara.api/v1/panel-auth/password')
    expect(JSON.parse(fake.requests[3]?.body ?? '{}')).toEqual({
      currentPassword: 'old-secret',
      newPassword: 'new-secret',
    })
  })

  it('logs out with DELETE and passes headers through', async () => {
    const fake = fakeFetch(() => json({ ok: true }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.panelAuth.logout({
        headers: { 'x-clara-panel-session': 'session-token' },
      })
    ).resolves.toEqual({ ok: true })

    expect(fake.requests[0]?.method).toBe('DELETE')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/panel-auth/login')
    expect(fake.requests[0]?.headers.get('x-clara-panel-session')).toBe('session-token')
  })

  it('reads hub status and logs with header passthrough', async () => {
    const status = { apiVersion: 21, generatedAt: '2026-12-20T00:00:00.000Z' }
    const logs = {
      generatedAt: '2026-12-20T00:00:00.000Z',
      events: [{ at: '2026-12-20T00:00:00.000Z', level: 'info', message: 'hub started' }],
    }
    const fake = fakeFetch((request) =>
      request.url.endsWith('/v1/status') ? json(status) : json(logs)
    )
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.hub.status({
        headers: { 'x-clara-panel-session': 'session-token' },
      })
    ).resolves.toEqual(status)
    await expect(
      client.hub.logs({
        headers: { 'x-clara-panel-session': 'session-token' },
      })
    ).resolves.toEqual(logs)

    expect(fake.requests[0]?.method).toBe('GET')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/status')
    expect(fake.requests[0]?.headers.get('x-clara-panel-session')).toBe('session-token')
    expect(fake.requests[1]?.method).toBe('GET')
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/logs')
    expect(fake.requests[1]?.headers.get('x-clara-panel-session')).toBe('session-token')
  })
})
