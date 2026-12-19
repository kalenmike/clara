import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  claraRoutingCatalogSchema,
  claraRoutingDefaultsSchema,
  type ClaraRoutingUpdate,
} from '@clara/api-contract'
import type { HarnessConnection, HarnessRequestInput } from '../src/harness/types.ts'
import { HarnessOfflineError } from '../src/harness/types.ts'
import { RoutingService, type RoutingHarness } from '../src/routing/service.ts'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

type FetchCall = { url: string; init?: RequestInit }

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function stubEngine(respond: () => Response | Promise<Response>): FetchCall[] {
  const calls: FetchCall[] = []
  vi.stubEnv('CLARA_ENGINE_TOKEN', 'test-token')
  vi.stubEnv('CLARA_ENGINE_CLIENT_URL', 'http://engine.test')
  vi.stubGlobal(
    'fetch',
    async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      calls.push({ url, init })
      return await respond()
    }
  )
  return calls
}

function routingResponse(scopes: unknown[] = [], workspace = '/work'): Response {
  return json({ workspace, scopes })
}

function connection(overrides: Partial<HarnessConnection> = {}): HarnessConnection {
  return {
    id: 'conn-1',
    harnessId: 'harness-1',
    kind: 'opencode',
    label: 'OpenCode',
    transport: 'local',
    online: true,
    capabilities: {},
    credentialConfigured: true,
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  }
}

type HarnessRequest = { harnessId: string; input: HarnessRequestInput; signal: AbortSignal }

function fakeHarness(
  connections: HarnessConnection[],
  respond: (path: string) => Response | Promise<Response>
): { harness: RoutingHarness; requests: HarnessRequest[] } {
  const requests: HarnessRequest[] = []
  const harness: RoutingHarness = {
    listAll: () => connections,
    requestFor: async (harnessId, input, signal) => {
      requests.push({ harnessId, input, signal })
      return await respond(input.path)
    },
  }
  return { harness, requests }
}

function provider(id: string, name: string) {
  return { id, name, activation: 'enabled', package: `@provider/${id}` }
}

function model(providerID: string, id: string, name: string, enabled = true) {
  return {
    id,
    modelID: id,
    providerID,
    name,
    capabilities: { tools: true, input: ['text'], output: ['text'] },
    variants: [],
    time: { released: 1 },
    cost: [],
    status: 'active',
    enabled,
    limit: { context: 1_000, output: 1_000 },
  }
}

function catalogResponse(path: string): Response {
  if (path === '/providers') {
    return json({ location: { directory: '/work' }, data: [provider('opencode', 'OpenCode')] })
  }
  if (path === '/models') {
    return json({
      location: { directory: '/work' },
      data: [model('opencode', 'gpt-5', 'GPT-5'), model('opencode', 'mini', 'Mini', false)],
    })
  }
  return json({ error: { code: 'not_found', message: 'not found' } }, 404)
}

describe('RoutingService', () => {
  it('reads routing scopes and maps snake_case rows into the API shape', async () => {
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
        {
          scope_type: 'step',
          scope_id: null,
          adapter: null,
          provider: 'opencode',
          model: null,
          updated_at: '2026-01-02T00:00:00.000Z',
        },
        {
          scope_type: 'unknown',
          scope_id: 'ignored',
        },
      ])
    )
    const service = new RoutingService({ available: () => true })

    const result = await service.read(' /work ')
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
        {
          scopeType: 'step',
          scopeId: '',
          adapter: '',
          provider: 'opencode',
          model: '',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
      ],
    })
    expect(claraRoutingDefaultsSchema.parse(result)).toEqual(result)
    expect(calls[0]?.url).toBe('http://engine.test/v1/routing?workspace=%2Fwork')
    expect(calls[0]?.init?.method).toBeUndefined()
    expect(calls[0]?.init?.headers).toMatchObject({
      accept: 'application/json',
      authorization: 'Bearer test-token',
    })

    await service.read()
    expect(calls[1]?.url).toBe('http://engine.test/v1/routing')
  })

  it('sends trimmed snake_case selections on update and clear', async () => {
    const calls = stubEngine(() => routingResponse())
    const onUpdate = vi.fn()
    const service = new RoutingService({ available: () => true, onUpdate })

    const updated = await service.update({
      workspace: ' /work ',
      scopeType: 'workspace',
      adapter: ' opencode ',
      provider: 'opencode',
      model: ' gpt-5 ',
    })
    expect(updated).toEqual({ workspace: '/work', scopes: [] })
    expect(calls[0]?.init?.method).toBe('PUT')
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      workspace: '/work',
      scope_type: 'workspace',
      adapter: 'opencode',
      provider: 'opencode',
      model: 'gpt-5',
    })
    expect(calls[0]?.init?.headers).toMatchObject({ 'content-type': 'application/json' })
    expect(onUpdate).toHaveBeenCalledTimes(1)

    await service.clear('step', ' plan ')
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({
      scope_type: 'step',
      scope_id: 'plan',
    })

    await service.clear('workspace', 'ignored')
    expect(JSON.parse(String(calls[2]?.init?.body))).toEqual({ scope_type: 'workspace' })
    expect(onUpdate).toHaveBeenCalledTimes(3)
  })

  it('rejects an invalid scope type or missing scope id before calling the engine', async () => {
    const calls = stubEngine(() => routingResponse())
    const service = new RoutingService({ available: () => true })

    await expect(
      service.update({ scopeType: 'neither' } as unknown as ClaraRoutingUpdate)
    ).rejects.toMatchObject({ status: 400, code: 'invalid_scope' })
    await expect(service.update({ scopeType: 'step' })).rejects.toMatchObject({
      status: 400,
      code: 'scope_id_required',
    })
    expect(calls).toHaveLength(0)
  })

  it('reports 503 when orchestration is unavailable', async () => {
    const calls = stubEngine(() => routingResponse())
    const onUpdate = vi.fn()
    const service = new RoutingService({ available: () => false, onUpdate })

    await expect(service.read()).rejects.toMatchObject({
      status: 503,
      code: 'routing_unavailable',
    })
    await expect(service.update({ scopeType: 'workspace' })).rejects.toMatchObject({
      status: 503,
      code: 'routing_unavailable',
    })
    await expect(service.clear('workspace')).rejects.toMatchObject({
      status: 503,
      code: 'routing_unavailable',
    })
    await expect(service.catalog('opencode')).rejects.toMatchObject({
      status: 503,
      code: 'routing_unavailable',
    })
    expect(calls).toHaveLength(0)
    expect(onUpdate).not.toHaveBeenCalled()
  })

  it('reports 503 when the engine token cannot be read', async () => {
    vi.stubEnv('CLARA_ENGINE_TOKEN', '')
    vi.stubEnv('CLARA_ORCHESTRATION_TOKEN', '')
    vi.stubEnv('CLARA_ENGINE_TOKEN_FILE', tmpdir())
    const fetchMock = vi.fn(async () => routingResponse())
    vi.stubGlobal('fetch', fetchMock)
    const service = new RoutingService({ available: () => true })

    await expect(service.read()).rejects.toMatchObject({
      status: 503,
      code: 'routing_unavailable',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('maps an unreachable engine, failed response, and invalid data to control errors', async () => {
    vi.stubEnv('CLARA_ENGINE_TOKEN', 'test-token')
    vi.stubEnv('CLARA_ENGINE_CLIENT_URL', 'http://engine.test')
    const log = vi.fn()
    vi.stubGlobal('fetch', async () => {
      throw new Error('connect ECONNREFUSED')
    })
    const service = new RoutingService({ available: () => true, log })
    await expect(service.read()).rejects.toMatchObject({
      status: 503,
      code: 'routing_unreachable',
    })
    expect(log).toHaveBeenCalledTimes(1)

    stubEngine(() => new Response('nope', { status: 500 }))
    await expect(service.read()).rejects.toMatchObject({
      status: 502,
      code: 'routing_failed',
    })

    stubEngine(() => json({ scopes: 'nope' }))
    await expect(service.read()).rejects.toMatchObject({
      status: 502,
      code: 'routing_invalid',
    })
  })

  it('returns an empty catalog with a warning when no adapter of that kind is online', async () => {
    const { harness, requests } = fakeHarness(
      [
        connection({ harnessId: 'h1', online: false }),
        connection({ harnessId: 'h2', kind: 'claude', online: true }),
        connection({ harnessId: 'h3', online: true, forgottenAt: 1 }),
      ],
      () => {
        throw new Error('an offline adapter must not be called')
      }
    )
    const service = new RoutingService({ harness, available: () => true })

    const catalog = await service.catalog(' opencode ')
    expect(catalog).toMatchObject({ kind: 'opencode', providers: [] })
    expect(catalog.warning).toContain('opencode')
    expect(claraRoutingCatalogSchema.parse(catalog)).toEqual(catalog)
    expect(requests).toHaveLength(0)
  })

  it('loads and maps providers and models from the online adapter', async () => {
    const { harness, requests } = fakeHarness([connection()], catalogResponse)
    const service = new RoutingService({ harness, available: () => true })

    const catalog = await service.catalog('opencode')
    expect(catalog).toEqual({
      kind: 'opencode',
      providers: [
        {
          id: 'opencode',
          name: 'OpenCode',
          models: [
            { id: 'gpt-5', name: 'GPT-5', providerID: 'opencode', enabled: true },
            { id: 'mini', name: 'Mini', providerID: 'opencode', enabled: false },
          ],
        },
      ],
    })
    expect(claraRoutingCatalogSchema.parse(catalog)).toEqual(catalog)
    expect(
      requests.map((request) => [request.harnessId, request.input.method, request.input.path])
    ).toEqual([
      ['harness-1', 'GET', '/providers'],
      ['harness-1', 'GET', '/models'],
    ])
    expect(requests[0]?.signal).toBeInstanceOf(AbortSignal)
  })

  it('maps adapter catalog failures to control errors', async () => {
    const blank = new RoutingService({
      harness: fakeHarness([connection()], catalogResponse).harness,
      available: () => true,
    })
    await expect(blank.catalog('   ')).rejects.toMatchObject({
      status: 400,
      code: 'invalid_adapter',
    })

    const noHarness = new RoutingService({ available: () => true })
    await expect(noHarness.catalog('opencode')).rejects.toMatchObject({
      status: 503,
      code: 'routing_unavailable',
    })

    const failed = new RoutingService({
      harness: fakeHarness([connection()], () => new Response('nope', { status: 500 })).harness,
      available: () => true,
    })
    await expect(failed.catalog('opencode')).rejects.toMatchObject({
      status: 502,
      code: 'catalog_failed',
    })

    const offline = new RoutingService({
      harness: fakeHarness([connection()], () => {
        throw new HarnessOfflineError()
      }).harness,
      available: () => true,
    })
    await expect(offline.catalog('opencode')).rejects.toMatchObject({
      status: 503,
      code: 'adapter_offline',
    })

    const invalid = new RoutingService({
      harness: fakeHarness([connection()], () => json({ data: 'nope' })).harness,
      available: () => true,
    })
    await expect(invalid.catalog('opencode')).rejects.toMatchObject({
      status: 502,
      code: 'catalog_invalid',
    })
  })
})
