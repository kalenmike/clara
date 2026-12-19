import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import {
  claraRoutingCatalogSchema,
  claraRoutingDefaultsSchema,
  type ClaraRoutingCatalog,
  type ClaraRoutingDefaults,
  type ClaraRoutingScopeType,
  type ClaraRoutingUpdate,
} from '@clara/api-contract'
import type { HarnessManager } from '../src/harness/manager.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../src/api/context.ts'
import { registerRoutingRoutes } from '../src/api/routes/routing.ts'
import { RoutingError, type RoutingService } from '../src/routing/service.ts'

type TestApp = Hono<{ Variables: ApiVariables }>

const defaultsValue: ClaraRoutingDefaults = {
  workspace: '/work',
  scopes: [
    {
      scopeType: 'workspace',
      scopeId: '/work',
      adapter: 'opencode',
      provider: 'opencode',
      model: 'gpt-5',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
}

const catalogValue: ClaraRoutingCatalog = {
  kind: 'opencode',
  providers: [
    {
      id: 'opencode',
      name: 'OpenCode',
      models: [{ id: 'gpt-5', name: 'GPT-5', providerID: 'opencode', enabled: true }],
    },
  ],
}

function fakeRouting() {
  const read = vi.fn(async (_workspace?: string): Promise<ClaraRoutingDefaults> => defaultsValue)
  const update = vi.fn(
    async (_input: ClaraRoutingUpdate): Promise<ClaraRoutingDefaults> => defaultsValue
  )
  const clear = vi.fn(
    async (_scopeType: ClaraRoutingScopeType, _scopeId?: string): Promise<ClaraRoutingDefaults> =>
      defaultsValue
  )
  const catalog = vi.fn(async (_adapterId: string): Promise<ClaraRoutingCatalog> => catalogValue)
  const service = { read, update, clear, catalog } as unknown as RoutingService
  return { service, read, update, clear, catalog, defaults: defaultsValue, catalogValue }
}

function createTestApp(routing?: RoutingService) {
  const app = new Hono<{ Variables: ApiVariables }>()
  let unexpected: unknown
  const deps: ApiDependencies = {
    harness: {} as unknown as HarnessManager,
    info: { version: '0.1.0', protocol: 1 },
    startedAt: 1000,
    canAccess: () => true,
    sessionCount: () => 0,
    ...(routing ? { routing: () => routing } : {}),
    log: () => undefined,
  }
  registerRoutingRoutes(app, deps)
  app.onError((error, c) => {
    if (error instanceof ApiRequestError) {
      return c.json(
        {
          error: {
            code: error.code,
            message: error.message,
            ...(error.details === undefined ? {} : { details: error.details }),
          },
        },
        error.status as 400
      )
    }
    unexpected = error
    return c.json({ error: { code: 'internal', message: 'unexpected' } }, 500)
  })
  return { app, unexpected: () => unexpected }
}

async function request(app: TestApp, path: string, init?: RequestInit): Promise<Response> {
  return await app.request(`http://clara.local${path}`, init)
}

function putJson(value: unknown): RequestInit {
  return {
    method: 'PUT',
    body: JSON.stringify(value),
    headers: { 'content-type': 'application/json' },
  }
}

describe('routing API routes', () => {
  it('reads routing defaults and forwards the workspace query', async () => {
    const fake = fakeRouting()
    const { app } = createTestApp(fake.service)

    const response = await request(app, '/v1/routing?workspace=%2Fwork')
    expect(response.status).toBe(200)
    expect(claraRoutingDefaultsSchema.parse(await response.json())).toEqual(fake.defaults)
    expect(fake.read).toHaveBeenCalledWith('/work')

    await request(app, '/v1/routing')
    expect(fake.read).toHaveBeenLastCalledWith(undefined)
  })

  it('validates and forwards routing updates and maps control errors', async () => {
    const fake = fakeRouting()
    const { app } = createTestApp(fake.service)

    const response = await request(
      app,
      '/v1/routing',
      putJson({
        workspace: '/work',
        scopeType: 'workspace',
        adapter: 'opencode',
        provider: 'opencode',
        model: 'gpt-5',
      })
    )
    expect(response.status).toBe(200)
    expect(claraRoutingDefaultsSchema.parse(await response.json())).toEqual(fake.defaults)
    expect(fake.update).toHaveBeenCalledWith({
      workspace: '/work',
      scopeType: 'workspace',
      adapter: 'opencode',
      provider: 'opencode',
      model: 'gpt-5',
    })

    for (const invalid of [{}, { scopeType: 'neither' }, { scopeType: 'workspace', adapter: 1 }]) {
      const bad = await request(app, '/v1/routing', putJson(invalid))
      expect(bad.status).toBe(400)
    }
    expect(fake.update).toHaveBeenCalledTimes(1)

    fake.update.mockRejectedValueOnce(
      new RoutingError(400, 'scope_id_required', 'A scope id is required')
    )
    const rejected = await request(app, '/v1/routing', putJson({ scopeType: 'step' }))
    expect(rejected.status).toBe(400)
    expect(await rejected.json()).toEqual({
      error: { code: 'scope_id_required', message: 'A scope id is required' },
    })
  })

  it('maps routing failures and rethrows unknown errors', async () => {
    const fake = fakeRouting()
    const { app } = createTestApp(fake.service)

    fake.read.mockRejectedValueOnce(
      new RoutingError(503, 'routing_unreachable', 'The engine is not reachable')
    )
    const response = await request(app, '/v1/routing')
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({
      error: { code: 'routing_unreachable', message: 'The engine is not reachable' },
    })

    fake.read.mockRejectedValueOnce(new Error('boom'))
    const second = createTestApp(fake.service)
    const failed = await request(second.app, '/v1/routing')
    expect(failed.status).toBe(500)
    expect(second.unexpected()).toBeInstanceOf(Error)
  })

  it('reports routing as unavailable when the service is not wired', async () => {
    const { app } = createTestApp()

    const cases: Array<{ path: string; init?: RequestInit }> = [
      { path: '/v1/routing' },
      { path: '/v1/routing', init: putJson({ scopeType: 'workspace' }) },
      { path: '/v1/routing/catalog?adapterId=opencode' },
    ]
    for (const item of cases) {
      const response = await request(app, item.path, item.init)
      expect(response.status).toBe(503)
      expect(await response.json()).toEqual({
        error: { code: 'routing_unavailable', message: 'Engine routing is unavailable' },
      })
    }
  })

  it('requires a valid adapterId and returns the routing catalog', async () => {
    const fake = fakeRouting()
    const { app } = createTestApp(fake.service)

    const response = await request(app, '/v1/routing/catalog?adapterId=%20opencode%20')
    expect(response.status).toBe(200)
    expect(claraRoutingCatalogSchema.parse(await response.json())).toEqual(fake.catalogValue)
    expect(fake.catalog).toHaveBeenCalledWith('opencode')

    for (const query of ['', '?adapterId=', '?adapterId=%20%20', `?adapterId=${'a'.repeat(201)}`]) {
      const bad = await request(app, `/v1/routing/catalog${query}`)
      expect(bad.status).toBe(400)
      expect(await bad.json()).toMatchObject({ error: { code: 'invalid_query' } })
    }
    expect(fake.catalog).toHaveBeenCalledTimes(1)
  })
})
