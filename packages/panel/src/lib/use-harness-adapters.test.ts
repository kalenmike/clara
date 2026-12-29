import { afterEach, describe, expect, it } from 'vitest'
import { configurePanelHubClient, PANEL_MUTATION_HEADER } from './hub-api.ts'
import { sendAdapterLifecycleAction } from './use-harness-adapters.ts'

type RecordedRequest = {
  method: string
  url: string
  headers: Headers
}

afterEach(() => configurePanelHubClient(null))

describe('sendAdapterLifecycleAction', () => {
  it('posts start and stop actions for the adapter kind through the hub client', async () => {
    const requests: RecordedRequest[] = []
    const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const request = new Request(input, init)
      requests.push({ method: request.method, url: request.url, headers: request.headers })
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    configurePanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: fetch as typeof globalThis.fetch,
    })

    await expect(sendAdapterLifecycleAction({ kind: 'opencode' }, 'start')).resolves.toEqual({
      ok: true,
    })
    await expect(sendAdapterLifecycleAction({ kind: 'opencode' }, 'stop')).resolves.toEqual({
      ok: true,
    })

    expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual([
      'POST http://panel.test/v1/adapters/opencode/start',
      'POST http://panel.test/v1/adapters/opencode/stop',
    ])
    expect(requests[0]?.headers.get(PANEL_MUTATION_HEADER)).toBe('1')
    expect(requests[1]?.headers.get(PANEL_MUTATION_HEADER)).toBe('1')
  })
})
