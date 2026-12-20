import { describe, expect, it } from 'vitest'
import { createClaraClient } from '../src/index.ts'

type Recorded = {
  method: string
  url: string
  headers: Headers
  body?: string
  signal?: AbortSignal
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
      ...(init?.signal ? { signal: init.signal } : {}),
    })
    return handler(request)
  }
  return { fetch: fetch as typeof globalThis.fetch, requests }
}

const generatedAt = '2026-12-20T00:00:00.000Z'

describe('Clara API client clients and devices', () => {
  it('reads the client snapshot and paired devices with headers and signals', async () => {
    const snapshot = {
      schemaVersion: 2,
      generatedAt,
      activePairedDevices: 0,
      connectedPairedDevices: 0,
      traffic: 'unavailable',
      clients: [],
      devices: [],
      pairing: [],
    }
    const devices = { generatedAt, devices: [] }
    const fake = fakeFetch((request) =>
      request.url.endsWith('/v1/clients') ? json(snapshot) : json(devices)
    )
    const client = createClaraClient({
      fetch: fake.fetch,
      headers: { authorization: 'Bearer hub-token' },
    })
    const controller = new AbortController()

    await expect(
      client.clients.status({
        headers: { 'x-clara-panel-session': 'session-token' },
        signal: controller.signal,
      })
    ).resolves.toEqual(snapshot)
    await expect(client.devices.list({ headers: { 'x-extra': 'one' } })).resolves.toEqual(devices)

    expect(fake.requests[0]?.method).toBe('GET')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/clients')
    expect(fake.requests[0]?.headers.get('authorization')).toBe('Bearer hub-token')
    expect(fake.requests[0]?.headers.get('x-clara-panel-session')).toBe('session-token')
    expect(fake.requests[0]?.signal).toBe(controller.signal)

    expect(fake.requests[1]?.method).toBe('GET')
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/devices')
    expect(fake.requests[1]?.headers.get('authorization')).toBe('Bearer hub-token')
    expect(fake.requests[1]?.headers.get('x-extra')).toBe('one')
  })

  it('creates and cancels browser pairings', async () => {
    const pairing = {
      id: 'pairing-1',
      code: 'clara1_code',
      link: 'https://clara.example/#pair=payload',
      wsUrl: 'ws://127.0.0.1:8788/ws',
      room: 'local',
      transport: 'local',
      fingerprint: 'fp',
      expiresAt: generatedAt,
    }
    const fake = fakeFetch((request) =>
      request.method === 'DELETE' ? json({ ok: true }) : json({ pairing })
    )
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.devices.createPairing(
        { localOnly: true },
        { headers: { 'x-clara-panel-session': 'session-token' } }
      )
    ).resolves.toEqual({ pairing })
    await expect(
      client.devices.cancelPairing(
        { pairingId: 'pair/1' },
        { headers: { 'x-clara-panel-session': 'session-token' } }
      )
    ).resolves.toEqual({ ok: true })

    expect(fake.requests[0]?.method).toBe('POST')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/devices/pairings')
    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({ localOnly: true })
    expect(fake.requests[0]?.headers.get('content-type')).toBe('application/json')
    expect(fake.requests[0]?.headers.get('x-clara-panel-session')).toBe('session-token')

    expect(fake.requests[1]?.method).toBe('DELETE')
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/devices/pairings/pair%2F1')
    expect(fake.requests[1]?.headers.get('x-clara-panel-session')).toBe('session-token')
  })

  it('sets aliases, revokes, revokes all, and purges devices', async () => {
    const fake = fakeFetch((request) => {
      if (request.url.endsWith('/v1/devices/revoke-all')) return json({ revoked: 2 })
      if (request.method === 'PATCH') return json({ id: 'device/1', alias: null })
      return json({ id: 'device/1' })
    })
    const client = createClaraClient({ fetch: fake.fetch })
    const options = { headers: { 'x-clara-panel-session': 'session-token' } }

    await expect(
      client.devices.setAlias({ id: 'device/1', alias: 'Desk MacBook' }, options)
    ).resolves.toEqual({ id: 'device/1', alias: null })
    await client.devices.setAlias({ id: 'device/1', alias: null }, options)
    await expect(client.devices.revoke({ id: 'device/1' }, options)).resolves.toEqual({
      id: 'device/1',
    })
    await expect(client.devices.revokeAll(options)).resolves.toEqual({ revoked: 2 })
    await expect(client.devices.purge({ id: 'device/1' }, options)).resolves.toEqual({
      id: 'device/1',
    })

    expect(fake.requests[0]?.method).toBe('PATCH')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/devices/device%2F1')
    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({ alias: 'Desk MacBook' })
    expect(fake.requests[0]?.headers.get('x-clara-panel-session')).toBe('session-token')

    expect(fake.requests[1]?.method).toBe('PATCH')
    expect(JSON.parse(fake.requests[1]?.body ?? '{}')).toEqual({ alias: null })

    expect(fake.requests[2]?.method).toBe('DELETE')
    expect(fake.requests[2]?.url).toBe('http://clara.api/v1/devices/device%2F1')
    expect(fake.requests[2]?.headers.get('x-clara-panel-session')).toBe('session-token')

    expect(fake.requests[3]?.method).toBe('POST')
    expect(fake.requests[3]?.url).toBe('http://clara.api/v1/devices/revoke-all')
    expect(fake.requests[3]?.body).toBeUndefined()
    expect(fake.requests[3]?.headers.get('x-clara-panel-session')).toBe('session-token')

    expect(fake.requests[4]?.method).toBe('POST')
    expect(fake.requests[4]?.url).toBe('http://clara.api/v1/devices/device%2F1/purge')
    expect(fake.requests[4]?.body).toBeUndefined()
    expect(fake.requests[4]?.headers.get('x-clara-panel-session')).toBe('session-token')
  })

  it('cancels an adapter pairing with an encoded id and header passthrough', async () => {
    const fake = fakeFetch(() => json({ ok: true }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.harness.pairing.cancel(
        { id: 'pair/1 x' },
        { headers: { 'x-clara-panel-session': 'session-token' } }
      )
    ).resolves.toEqual({ ok: true })

    expect(fake.requests[0]?.method).toBe('DELETE')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/harness/pairings/pair%2F1%20x')
    expect(fake.requests[0]?.headers.get('x-clara-panel-session')).toBe('session-token')
  })
})
