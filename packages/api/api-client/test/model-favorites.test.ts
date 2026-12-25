import { describe, expect, it } from 'vitest'
import { createClaraClient } from '../src/index.ts'

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function fakeFetch(handler: (request: Request) => Response | Promise<Response>) {
  const requests: Array<{ method: string; url: string; body?: string }> = []
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init)
    requests.push({
      method: request.method,
      url: request.url,
      ...(typeof init?.body === 'string' ? { body: init.body } : {}),
    })
    return handler(request)
  }
  return { fetch: fetch as typeof globalThis.fetch, requests }
}

const favorite = {
  harnessKind: 'opencode',
  providerID: 'anthropic',
  modelID: 'claude-sonnet-4-5',
}

describe('model favorite client methods', () => {
  it('reads and patches the shared hub list', async () => {
    const fake = fakeFetch((request) => {
      if (request.method === 'PATCH') return json({ favorites: [favorite] })
      return json({ favorites: [] })
    })
    const client = createClaraClient({ fetch: fake.fetch })

    await expect(client.modelFavorites.get()).resolves.toEqual({ favorites: [] })
    await expect(client.modelFavorites.update({ add: [favorite] })).resolves.toEqual({
      favorites: [favorite],
    })
    await expect(client.modelFavorites.update({ remove: [favorite] })).resolves.toEqual({
      favorites: [favorite],
    })

    expect(fake.requests).toEqual([
      { method: 'GET', url: 'http://clara.api/v1/model-favorites' },
      {
        method: 'PATCH',
        url: 'http://clara.api/v1/model-favorites',
        body: JSON.stringify({ add: [favorite] }),
      },
      {
        method: 'PATCH',
        url: 'http://clara.api/v1/model-favorites',
        body: JSON.stringify({ remove: [favorite] }),
      },
    ])
  })
})
