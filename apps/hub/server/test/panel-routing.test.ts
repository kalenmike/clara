import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPanelRoutingControl, type PanelCaseHarness } from '../src/panel/controls.ts'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

type FetchCall = { url: string; init?: RequestInit }

function stubEngine(respond: () => Response): FetchCall[] {
  const calls: FetchCall[] = []
  vi.stubEnv('CLARA_ENGINE_TOKEN', 'test-token')
  vi.stubEnv('CLARA_ENGINE_CLIENT_URL', 'http://engine.test')
  vi.stubGlobal(
    'fetch',
    async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      calls.push({ url, init })
      return respond()
    }
  )
  return calls
}

function routingResponse(scopes: unknown[] = []): Response {
  return new Response(JSON.stringify({ workspace: '/work', scopes }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

describe('panel routing control', () => {
  it('maps engine snake_case rows into the camelCase panel shape', async () => {
    const calls = stubEngine(() =>
      routingResponse([
        {
          scope_type: 'workspace',
          scope_id: '/work',
          adapter: 'opencode',
          provider: null,
          model: 'gpt-5',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ])
    )
    const control = createPanelRoutingControl({ available: () => true })

    const result = await control.read()
    expect(result).toEqual({
      workspace: '/work',
      scopes: [
        {
          scopeType: 'workspace',
          scopeId: '/work',
          adapter: 'opencode',
          provider: '',
          model: 'gpt-5',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    })
    expect(calls[0]?.url).toBe('http://engine.test/v1/routing')
    expect((calls[0]?.init?.headers as Record<string, string>).authorization).toBe(
      'Bearer test-token'
    )
  })

  it('sends a workspace selection and a scope clear as snake_case', async () => {
    const calls = stubEngine(() => routingResponse())
    const control = createPanelRoutingControl({ available: () => true })

    await control.update({
      workspace: '/work',
      scopeType: 'workspace',
      adapter: ' opencode ',
      provider: 'opencode',
      model: 'gpt-5',
    })
    expect(calls[0]?.init?.method).toBe('PUT')
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      workspace: '/work',
      scope_type: 'workspace',
      adapter: 'opencode',
      provider: 'opencode',
      model: 'gpt-5',
    })

    await control.clear('step', 'plan')
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({
      scope_type: 'step',
      scope_id: 'plan',
    })
  })

  it('fails with 503 when orchestration is unavailable or the engine is unreachable', async () => {
    const unavailable = createPanelRoutingControl({ available: () => false })
    await expect(unavailable.read()).rejects.toMatchObject({
      status: 503,
      code: 'routing_unavailable',
    })

    vi.stubEnv('CLARA_ENGINE_TOKEN', 'test-token')
    vi.stubGlobal('fetch', async () => {
      throw new Error('connect ECONNREFUSED')
    })
    const unreachable = createPanelRoutingControl({ available: () => true })
    await expect(unreachable.read()).rejects.toMatchObject({
      status: 503,
      code: 'routing_unreachable',
    })
  })

  it('returns an empty catalog with a warning when no adapter of that kind is online', async () => {
    const harness = {
      listAll: () => [{ id: '1', harnessId: 'h1', kind: 'opencode', online: false }],
      requestFor: async () => {
        throw new Error('an offline adapter must not be called')
      },
    } as unknown as PanelCaseHarness
    const control = createPanelRoutingControl({ harness, available: () => true })

    const catalog = await control.catalog('opencode')
    expect(catalog).toMatchObject({ kind: 'opencode', providers: [] })
    expect(catalog.warning).toContain('opencode')
  })
})
