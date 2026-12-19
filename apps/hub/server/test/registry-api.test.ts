import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { afterEach, describe, expect, it } from 'vitest'
import {
  defaultRegistryConfig,
  writeRegistryConfig,
  type RegistrySourceConfig,
} from '@clara/registry'
import type { ServerConfig } from '../src/config.ts'
import { ApiRequestError, type ApiDependencies, type ApiVariables } from '../src/api/context.ts'
import { registerRegistryRoutes } from '../src/api/routes/registry.ts'
import { RegistryService } from '../src/registry/registry-service.ts'
import { RegistryFixture, publishRegistry } from '../../../../packages/registry/test/fixture.ts'

const tempDirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-registry-api-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function config(
  dir = tempDir(),
  registries: Record<string, RegistrySourceConfig> = {}
): ServerConfig {
  const registriesPath = join(dir, 'config.json')
  const registryConfig = defaultRegistryConfig()
  registryConfig.registries = registries
  writeRegistryConfig(registryConfig, { path: registriesPath })
  return {
    local: { host: '127.0.0.1', bindHost: '127.0.0.1', port: 8788 },
    pairingBaseUrl: 'https://clara.example',
    configDir: dir,
    configPath: join(dir, 'server.json'),
    dataDir: dir,
    dbPath: join(dir, 'clara.db'),
    registriesPath,
    registries: [],
    registryCacheDir: join(dir, 'cache', 'registry'),
    sources: {
      localHost: 'default',
      localBindHost: 'default',
      localPort: 'default',
      relayUrl: 'none',
      relayRoom: 'none',
      agentToken: 'none',
      pairingBaseUrl: 'default',
    },
  }
}

function source(url: string, overrides: Partial<RegistrySourceConfig> = {}): RegistrySourceConfig {
  return {
    url,
    priority: 100,
    trusted: true,
    enabled: true,
    ...overrides,
  }
}

function adapterFixture(version = '1.2.3', baseUrl = 'https://registry.test/v1'): RegistryFixture {
  const fixture = new RegistryFixture(baseUrl)
  publishRegistry(fixture, [
    {
      section: 'adapters',
      provider: 'clara',
      product: 'opencode',
      version,
      artifacts: { 'linux-x64': 'adapter-binary' },
      install: '#!/bin/sh\necho install\n',
    },
  ])
  return fixture
}

function testApp(registry?: RegistryService): Hono<{ Variables: ApiVariables }> {
  const app = new Hono<{ Variables: ApiVariables }>()
  registerRegistryRoutes(app, {
    registry: () => registry,
    log: () => undefined,
  } as unknown as ApiDependencies)
  app.onError((error, c) => {
    if (error instanceof ApiRequestError) {
      return c.json({ error: { code: error.code, message: error.message } }, error.status as 400)
    }
    return c.json(
      { error: { code: 'internal', message: 'The hub API could not complete the request' } },
      500
    )
  })
  return app
}

async function request(
  app: Hono<{ Variables: ApiVariables }>,
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  return await app.request(path, init)
}

function jsonRequest(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }
}

describe('hub registry API', () => {
  it('lists, adds, reads, updates, checks, catalogs, and deletes sources', async () => {
    const fixture = adapterFixture()
    const serviceConfig = config(tempDir(), { official: source(fixture.baseUrl) })
    const service = new RegistryService({
      config: serviceConfig,
      fetchImpl: fixture.fetch,
      kinds: ['opencode'],
      env: {},
      log: () => undefined,
    })
    const app = testApp(service)

    const listed = await request(app, '/v1/registry-sources')
    expect(listed.status).toBe(200)
    const listedBody = (await listed.json()) as {
      path: string
      provider: string
      checkedAt: string
      sources: Array<{ id: string; status: string; errors: string[] }>
    }
    expect(listedBody).toMatchObject({
      path: serviceConfig.registriesPath,
      provider: 'clara',
      sources: [{ id: 'official', status: 'unsigned', errors: [] }],
    })
    expect(Number.isNaN(Date.parse(listedBody.checkedAt))).toBe(false)

    const created = await request(
      app,
      '/v1/registry-sources',
      jsonRequest('POST', { id: 'dev', url: fixture.baseUrl, priority: 1_000 })
    )
    expect(created.status).toBe(200)
    const createdBody = (await created.json()) as {
      sources: Array<{ id: string; priority: number }>
    }
    expect(createdBody.sources.map((entry) => entry.id)).toEqual(['official', 'dev'])
    expect(createdBody.sources[1]?.priority).toBe(1_000)

    const single = await request(app, '/v1/registry-sources/dev')
    expect(single.status).toBe(200)
    const singleBody = (await single.json()) as { source: { id: string; status: string } }
    expect(singleBody.source).toMatchObject({ id: 'dev', status: 'unsigned' })

    const updated = await request(
      app,
      '/v1/registry-sources/dev',
      jsonRequest('PATCH', { priority: 50, trusted: false })
    )
    expect(updated.status).toBe(200)
    const updatedBody = (await updated.json()) as {
      sources: Array<{ id: string; priority: number; trusted: boolean }>
    }
    expect(updatedBody.sources[1]).toMatchObject({ id: 'dev', priority: 50, trusted: false })

    const checked = await request(app, '/v1/registry-sources/dev/check', {
      method: 'POST',
    })
    expect(checked.status).toBe(200)
    const checkedBody = (await checked.json()) as { source: { id: string; status: string } }
    expect(checkedBody.source).toMatchObject({ id: 'dev', status: 'unsigned' })

    const catalog = await request(app, '/v1/registry/catalog?refresh=true')
    expect(catalog.status).toBe(200)
    const catalogBody = (await catalog.json()) as {
      provider: string
      packages: Array<Record<string, unknown>>
      sources: Array<{ id: string }>
    }
    expect(catalogBody.provider).toBe('clara')
    expect(catalogBody.sources.map((entry) => entry.id)).toEqual(['official', 'dev'])
    expect(catalogBody.packages).toContainEqual(
      expect.objectContaining({
        registryId: 'official',
        provider: 'clara',
        section: 'adapters',
        product: 'opencode',
        latestVersion: '1.2.3',
      })
    )

    const deleted = await request(app, '/v1/registry-sources/dev', { method: 'DELETE' })
    expect(deleted.status).toBe(200)
    const deletedBody = (await deleted.json()) as { sources: Array<{ id: string }> }
    expect(deletedBody.sources.map((entry) => entry.id)).toEqual(['official'])
  })

  it('returns not-found and validation errors from the routes', async () => {
    const fixture = adapterFixture()
    const app = testApp(
      new RegistryService({
        config: config(tempDir(), { official: source(fixture.baseUrl) }),
        fetchImpl: fixture.fetch,
        kinds: ['opencode'],
        env: {},
        log: () => undefined,
      })
    )

    const missing = await request(app, '/v1/registry-sources/missing')
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({
      error: {
        code: 'registry_source_not_found',
        message: 'No registry source named missing.',
      },
    })

    const duplicate = await request(
      app,
      '/v1/registry-sources',
      jsonRequest('POST', { id: 'official', url: fixture.baseUrl })
    )
    expect(duplicate.status).toBe(409)
    expect(await duplicate.json()).toEqual({
      error: {
        code: 'registry_source_exists',
        message: 'A registry source named official already exists.',
      },
    })

    const last = await request(app, '/v1/registry-sources/official', { method: 'DELETE' })
    expect(last.status).toBe(400)
    expect(await last.json()).toEqual({
      error: {
        code: 'registry_source_required',
        message: 'Keep at least one registry source so adapter and theme installs still work.',
      },
    })

    const invalidCreate = await request(
      app,
      '/v1/registry-sources',
      jsonRequest('POST', { id: 'Bad Id', url: fixture.baseUrl })
    )
    expect(invalidCreate.status).toBe(400)

    const invalidUpdate = await request(
      app,
      '/v1/registry-sources/official',
      jsonRequest('PATCH', { priority: 1.5 })
    )
    expect(invalidUpdate.status).toBe(400)

    const invalidRefresh = await request(app, '/v1/registry-sources?refresh=maybe')
    expect(invalidRefresh.status).toBe(400)
  })

  it('maps structured service errors and rethrows unknown failures', async () => {
    const registry = {
      sources: async () => {
        throw { status: 409, code: 'registry_conflict', message: 'Registry source conflict.' }
      },
      catalog: async () => {
        throw new Error('unexpected registry failure')
      },
    } as unknown as RegistryService
    const app = testApp(registry)

    const mapped = await request(app, '/v1/registry-sources')
    expect(mapped.status).toBe(409)
    expect(await mapped.json()).toEqual({
      error: { code: 'registry_conflict', message: 'Registry source conflict.' },
    })

    const unknown = await request(app, '/v1/registry/catalog')
    expect(unknown.status).toBe(500)
    expect(await unknown.json()).toEqual({
      error: {
        code: 'internal',
        message: 'The hub API could not complete the request',
      },
    })
  })

  it('reports 503 when the registry service is unavailable', async () => {
    const app = testApp(undefined)
    const response = await request(app, '/v1/registry-sources')
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({
      error: {
        code: 'registry_unavailable',
        message: 'The registry is not available.',
      },
    })
  })

  it('passes refresh flags and forced checks to the service', async () => {
    const calls: string[] = []
    const sourceView = {
      id: 'official',
      url: 'https://registry.test/v1',
      priority: 100,
      trusted: true,
      enabled: true,
      publicKeyConfigured: false,
      status: 'ok',
      errors: [],
    }
    const checkedAt = new Date(0).toISOString()
    const sources = {
      path: '/tmp/clara/config.json',
      provider: 'clara',
      checkedAt,
      sources: [sourceView],
    }
    const catalog = { provider: 'clara', checkedAt, packages: [], sources: [sourceView] }
    const registry = {
      sources: async (force: boolean) => {
        calls.push(`sources:${force}`)
        return sources
      },
      catalog: async (force: boolean) => {
        calls.push(`catalog:${force}`)
        return catalog
      },
      checkSource: async (id: string, force: boolean) => {
        calls.push(`check:${id}:${force}`)
        return sourceView
      },
      addSource: async (input: { id: string }) => {
        calls.push(`add:${input.id}`)
        return sources
      },
      updateSource: async (id: string, input: { priority?: number }) => {
        calls.push(`update:${id}:${input.priority}`)
        return sources
      },
      deleteSource: async (id: string) => {
        calls.push(`delete:${id}`)
        return sources
      },
    } as unknown as RegistryService
    const app = testApp(registry)

    await request(app, '/v1/registry-sources')
    await request(app, '/v1/registry-sources?refresh=true')
    await request(app, '/v1/registry/catalog')
    await request(app, '/v1/registry/catalog?refresh=true')
    await request(app, '/v1/registry-sources/official/check', { method: 'POST' })
    await request(
      app,
      '/v1/registry-sources',
      jsonRequest('POST', { id: 'dev', url: 'http://127.0.0.1:8799' })
    )
    await request(app, '/v1/registry-sources/official', jsonRequest('PATCH', { priority: 75 }))
    await request(app, '/v1/registry-sources/official', { method: 'DELETE' })

    expect(calls).toEqual([
      'sources:false',
      'sources:true',
      'catalog:false',
      'catalog:true',
      'check:official:true',
      'add:dev',
      'update:official:75',
      'delete:official',
    ])
  })
})
