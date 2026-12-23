import { describe, expect, it } from 'vitest'
import { createAdapterApp } from '../src/handler.ts'
import { OpenCodeGateway } from '../src/opencode.ts'
import { createFakeFetch, emptyResponse, jsonResponse } from './fake-opencode.ts'

function fixture(respond: () => Response) {
  const { fetch, requests } = createFakeFetch(respond)
  const app = createAdapterApp({
    opencode: new OpenCodeGateway({ url: 'http://opencode.test', password: 'secret', fetch }),
    info: {
      protocol: 3,
      adapter: { name: 'opencode', version: '0.1.0' },
      harness: { kind: 'opencode' },
      capabilities: { usage: true },
    },
  })
  return { requests, read: () => app.request('/harness/v1/usage?directory=%2Frepo') }
}

const window = (percent: number, limited = false) => ({ percent, limited, resetsAt: 1_798_416_000 })

describe('OpenCode Go usage', () => {
  it('maps the Go allowance and authenticates the scoped request', async () => {
    const { read, requests } = fixture(() =>
      jsonResponse({
        location: { directory: '/repo' },
        data: {
          workspace: { id: 'org_1', usageURL: 'https://example.test' },
          go: { rolling: window(0), weekly: window(4), monthly: window(100, true) },
          budgets: [],
        },
      })
    )
    const response = await read()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      data: {
        providerID: 'opencode-go',
        plan: 'OpenCode Go',
        windows: [
          { id: 'rolling', label: 'Rolling limit', usedPercent: 0, resetsAt: 1_798_416_000 },
          { id: 'weekly', label: 'Weekly limit', usedPercent: 4, resetsAt: 1_798_416_000 },
          {
            id: 'monthly',
            label: 'Monthly limit',
            usedPercent: 100,
            resetsAt: 1_798_416_000,
            limited: true,
          },
        ],
      },
    })
    expect(requests[0]?.url.pathname).toBe('/api/experimental/usage/limits')
    expect(requests[0]?.url.searchParams.get('location[directory]')).toBe('/repo')
    expect(requests[0]?.headers.get('authorization')).toMatch(/^Basic /)
  })

  it.each([
    ['an older server without the route', () => emptyResponse(404)],
    ['a signed-out location', () => jsonResponse({ data: null })],
    ['a workspace without Go', () => jsonResponse({ data: { workspace: {}, budgets: [] } })],
    ['an unknown shape', () => jsonResponse({ data: { go: { weekly: { percent: 'x' } } } })],
  ])('reports no plan for %s', async (_name, respond) => {
    const response = await fixture(respond).read()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ data: null })
  })

  it('reports a failing server as an error', async () => {
    const response = await fixture(() => emptyResponse(500)).read()

    expect(response.ok).toBe(false)
  })
})
