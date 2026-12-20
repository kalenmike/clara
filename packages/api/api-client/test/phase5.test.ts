import { describe, expect, it } from 'vitest'
import { createClaraClient } from '../src/index.ts'

type Recorded = {
  method: string
  url: string
  body?: string
}

function fakeFetch(): {
  fetch: typeof globalThis.fetch
  requests: Recorded[]
} {
  const requests: Recorded[] = []
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init)
    requests.push({
      method: request.method,
      url: request.url,
      ...(typeof init?.body === 'string' ? { body: init.body } : {}),
    })
    return new Response('{}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  return { fetch: fetch as typeof globalThis.fetch, requests }
}

describe('Clara API client Phase 5 hub controls', () => {
  it('calls control, config, relay, and push methods', async () => {
    const fake = fakeFetch()
    const client = createClaraClient({ fetch: fake.fetch })

    await client.controls.get()
    await client.controls.setFeature({ feature: 'relay', enabled: true })
    await client.controls.setStopped({ stopped: true })
    await client.controls.setMonitoring({ enabled: false })
    await client.controls.setSync({ enabled: true, intervalMs: 60_000 })
    await client.config.get()
    await client.config.update({ localAccess: 'custom', localBindHost: '127.0.0.1' })
    await client.relay.update({ url: 'wss://relay.example', agentToken: 'token' })
    await client.relay.clear()
    await client.relay.regenerateRoom()
    await client.push.reloadStorage()
    await client.push.resetStorage()

    expect(fake.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'GET http://clara.api/v1/controls',
      'PUT http://clara.api/v1/features/relay',
      'PUT http://clara.api/v1/agent/stopped',
      'PUT http://clara.api/v1/monitoring',
      'PUT http://clara.api/v1/sync',
      'GET http://clara.api/v1/config',
      'PATCH http://clara.api/v1/config',
      'PUT http://clara.api/v1/relay',
      'DELETE http://clara.api/v1/relay',
      'POST http://clara.api/v1/relay/room',
      'POST http://clara.api/v1/push/storage/reload',
      'POST http://clara.api/v1/push/storage/reset',
    ])
    expect(JSON.parse(fake.requests[1]?.body ?? '{}')).toEqual({ enabled: true })
    expect(JSON.parse(fake.requests[2]?.body ?? '{}')).toEqual({ stopped: true })
    expect(JSON.parse(fake.requests[4]?.body ?? '{}')).toEqual({
      enabled: true,
      intervalMs: 60_000,
    })
    expect(JSON.parse(fake.requests[6]?.body ?? '{}')).toEqual({
      localAccess: 'custom',
      localBindHost: '127.0.0.1',
    })
    expect(JSON.parse(fake.requests[7]?.body ?? '{}')).toEqual({
      url: 'wss://relay.example',
      agentToken: 'token',
    })
  })

  it('calls history, Case settings, catalog, and thread monitor methods', async () => {
    const fake = fakeFetch()
    const client = createClaraClient({ fetch: fake.fetch })

    await client.history.settings()
    await client.history.updateSettings({ enabled: true, archiveSealDays: 7 })
    await client.history.clearThread({ threadID: 'thread/1' })
    await client.history.clear()
    await client.cases.settings()
    await client.cases.updateSettings({ enabled: true, target: 'thread' })
    await client.cases.catalog({ adapterId: 'adapter/1' })
    await client.thread.monitor({
      harnessID: 'harness-1',
      running: true,
      archived: false,
      q: 'build',
      limit: 25,
    })

    expect(fake.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'GET http://clara.api/v1/history/settings',
      'PATCH http://clara.api/v1/history/settings',
      'DELETE http://clara.api/v1/history/threads/thread%2F1',
      'DELETE http://clara.api/v1/history',
      'GET http://clara.api/v1/cases/settings',
      'PATCH http://clara.api/v1/cases/settings',
      'GET http://clara.api/v1/cases/catalog?adapterId=adapter%2F1',
      'GET http://clara.api/v1/threads/monitor?harnessID=harness-1&running=true&archived=false&q=build&limit=25',
    ])
    expect(JSON.parse(fake.requests[1]?.body ?? '{}')).toEqual({
      enabled: true,
      archiveSealDays: 7,
    })
    expect(JSON.parse(fake.requests[5]?.body ?? '{}')).toEqual({
      enabled: true,
      target: 'thread',
    })
  })

  it('calls Cloudflare accounts, zones, deploy, and token forget methods', async () => {
    const fake = fakeFetch()
    const client = createClaraClient({ fetch: fake.fetch })
    const accountId = 'a'.repeat(32)

    await client.cloudflare.accounts({ token: 'token' })
    await client.cloudflare.zones({ token: 'token', accountId })
    await client.cloudflare.deploy({
      accountId,
      scriptName: 'clara-relay',
      previewUrls: true,
      customDomain: { hostname: 'relay.example.com', zoneId: 'zone-1' },
    })
    await client.cloudflare.forget()

    expect(fake.requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'POST http://clara.api/v1/relay/cloudflare/accounts',
      'POST http://clara.api/v1/relay/cloudflare/zones',
      'POST http://clara.api/v1/relay/cloudflare/deploy',
      'DELETE http://clara.api/v1/relay/cloudflare',
    ])
    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({ token: 'token' })
    expect(JSON.parse(fake.requests[2]?.body ?? '{}')).toMatchObject({
      accountId,
      previewUrls: true,
      customDomain: { hostname: 'relay.example.com', zoneId: 'zone-1' },
    })
  })
})
