import { describe, expect, it } from 'vitest'
import { createClaraClient, ClaraApiError } from '../src/index.ts'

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

describe('Clara API client', () => {
  it('lists spaces with query parameters', async () => {
    const fake = fakeFetch(() => json([{ id: 's1' }]))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.space.list({ archived: true })).resolves.toEqual([{ id: 's1' }])
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/spaces?archived=true')
  })

  it('reads inbox and outbox activity across paired harnesses', async () => {
    const fake = fakeFetch(() => json({ data: [], harnesses: [] }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.activity.sessions()).resolves.toEqual({ data: [], harnesses: [] })
    expect(fake.requests[0]?.method).toBe('GET')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/activity/sessions')

    await client.activity.sessions({ space: 's1' })
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/activity/sessions?space=s1')

    await client.activity.sessions({ space: 's1', refresh: true })
    expect(fake.requests[2]?.url).toBe(
      'http://clara.api/v1/activity/sessions?space=s1&refresh=true'
    )
  })

  it('batches session signals into one read', async () => {
    const fake = fakeFetch(() => json({ data: [] }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.session.signals({
        sessions: [
          { sessionID: 's/1', updated: 10 },
          { sessionID: 's2', updated: 20 },
        ],
      })
    ).resolves.toEqual({ data: [] })

    expect(fake.requests[0]?.method).toBe('GET')
    const url = new URL(fake.requests[0]!.url)
    expect(url.pathname).toBe('/v1/sessions/signals')
    expect(url.searchParams.get('sessions')).toBe('s/1@10,s2@20')
  })

  it('sends a prompt to the session endpoint', async () => {
    const fake = fakeFetch(() => json({ id: 'inbox-1' }))
    const client = createClaraClient({ fetch: fake.fetch })

    await client.session.prompt({ sessionID: 's/1', text: 'hello', delivery: 'steer' })

    expect(fake.requests[0]?.method).toBe('POST')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/sessions/s%2F1/prompt')
    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({
      text: 'hello',
      delivery: 'steer',
    })
  })

  it('cancels a form with a DELETE body', async () => {
    const fake = fakeFetch(() => new Response(null, { status: 204 }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.session.form.cancel({ sessionID: 's1', formID: 'f1', message: 'no' })
    ).resolves.toBeUndefined()

    expect(fake.requests[0]?.method).toBe('DELETE')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/sessions/s1/forms/f1')
    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({ message: 'no' })
  })

  it('maps VCS diff and Git log to read-only GET requests', async () => {
    const fake = fakeFetch(() => json({ data: [] }))
    const client = createClaraClient({ fetch: fake.fetch })

    await client.vcs.diff({
      location: { directory: '/repo' },
      harnessID: 'h1',
      mode: 'working',
      context: 0,
    })
    await client.git.log({ directory: '/repo', harnessID: 'h1', since: 1, until: 2 })

    expect(fake.requests[0]?.method).toBe('GET')
    expect(fake.requests[0]?.url).toBe(
      'http://clara.api/v1/vcs/diff?directory=%2Frepo&harnessID=h1&mode=working&context=0'
    )
    expect(fake.requests[1]?.url).toBe(
      'http://clara.api/v1/git/log?directory=%2Frepo&harnessID=h1&since=1&until=2'
    )
  })

  it('scopes session creation, lists, and catalogs to a harness', async () => {
    const fake = fakeFetch((request) =>
      request.url.includes('/v1/sessions') ? json({ id: 's1' }) : json({ data: [] })
    )
    const client = createClaraClient({ fetch: fake.fetch })

    await client.session.create({
      harnessID: 'h1',
      location: { directory: '/repo' },
    })
    await client.session.list({ project: 'p1', harnessID: 'h1' })
    await client.agent.list({ harnessID: 'h1' })
    await client.model.list({ harnessID: 'h1' })

    expect(JSON.parse(fake.requests[0]?.body ?? '{}')).toEqual({
      harnessID: 'h1',
      location: { directory: '/repo' },
    })
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/sessions?project=p1&harnessID=h1')
    expect(fake.requests[2]?.url).toBe('http://clara.api/v1/agents?harnessID=h1')
    expect(fake.requests[3]?.url).toBe('http://clara.api/v1/models?harnessID=h1')
  })

  it('returns undefined for a no-content response', async () => {
    const fake = fakeFetch(() => new Response(null, { status: 204 }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.session.remove({ sessionID: 's1' })).resolves.toBeUndefined()
  })

  it('throws a typed error for API failures', async () => {
    const fake = fakeFetch(() => json({ error: { code: 'not_found', message: 'missing' } }, 404))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.session.get({ sessionID: 's1' })).rejects.toMatchObject({
      name: 'ClaraApiError',
      status: 404,
      code: 'not_found',
      message: 'missing',
    })
    await expect(client.session.get({ sessionID: 's1' })).rejects.toBeInstanceOf(ClaraApiError)
  })

  it('reads hub status from the info endpoint', async () => {
    const fake = fakeFetch(() => json({ api: { version: 'v1' } }))
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.server.status()).resolves.toEqual({ api: { version: 'v1' } })
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/info')
  })

  it('retracts, restores, and discards a message rollback', async () => {
    const fake = fakeFetch((request) => {
      if (request.url.endsWith('/retract') && request.method === 'POST') {
        return json({ kind: 'reverted', revert: { messageID: 'm1' } })
      }
      return new Response(null, { status: 204 })
    })
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(
      client.session.retract({ sessionID: 's1', messageID: 'm1', files: false })
    ).resolves.toEqual({ kind: 'reverted', revert: { messageID: 'm1' } })
    expect(fake.requests[0]?.method).toBe('POST')
    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/sessions/s1/retract')
    expect(fake.requests[0]?.body).toBe('{"messageID":"m1","files":false}')

    await client.session.unretract({ sessionID: 's1' })
    await client.session.commitRetract({ sessionID: 's1' })
    expect(fake.requests[1]?.method).toBe('DELETE')
    expect(fake.requests[1]?.url).toBe('http://clara.api/v1/sessions/s1/retract')
    expect(fake.requests[2]?.method).toBe('POST')
    expect(fake.requests[2]?.url).toBe('http://clara.api/v1/sessions/s1/retract/commit')
  })

  it('reads the theme catalog and one nested theme file', async () => {
    const fake = fakeFetch((request) =>
      request.url.endsWith('/v1/themes')
        ? json({ provider: 'clara', checkedAt: 'now', sources: [], themes: [] })
        : json({ schemaVersion: 1, name: 'Aurora' })
    )
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.theme.catalog()).resolves.toMatchObject({ provider: 'clara' })
    await expect(
      client.theme.file({
        registryId: 'official',
        provider: 'clara',
        product: 'aurora',
        version: '1.0.0',
        file: '1.0.0/themes/aurora.json',
      })
    ).resolves.toMatchObject({ name: 'Aurora' })

    expect(fake.requests[0]?.url).toBe('http://clara.api/v1/themes')
    expect(fake.requests[1]?.url).toBe(
      'http://clara.api/v1/themes/official/clara/aurora/1.0.0/1.0.0/themes/aurora.json'
    )
  })

  it('passes an abort signal to the transport', async () => {
    const controller = new AbortController()
    let seen: AbortSignal | undefined
    const fake = fakeFetch((request) => {
      seen = request.signal
      return json({ id: 'p1' })
    })
    const client = createClaraClient({ fetch: fake.fetch })

    await client.session.get({ sessionID: 's1' }, { signal: controller.signal })
    controller.abort()
    expect(seen?.aborted).toBe(true)
  })
})
