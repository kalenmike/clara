import { mkdtempSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  defaultRegistryConfig,
  writeRegistryConfig,
  type RegistrySourceConfig,
} from '@clara/registry'
import type { ServerConfig } from '../src/config.ts'
import { RegistryService } from '../src/registry/registry-service.ts'
import { RegistryFixture, publishRegistry } from '../../../../packages/registry/test/fixture.ts'

const tempDirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-registry-service-'))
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

function adapterFixture(baseUrl: string, version: string): RegistryFixture {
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

describe('registry service config reload', () => {
  it('sees a same-size config change from another service after the mtime changes', async () => {
    const first = adapterFixture('https://first.test/v1', '1.0.0')
    const second = adapterFixture('https://other.test/v1', '2.0.0')
    const dir = tempDir()
    const serviceConfig = config(dir, { official: source(first.baseUrl) })
    const fetchImpl: typeof fetch = (input, init) => {
      const url = String(input)
      return url.startsWith(second.baseUrl) ? second.fetch(input, init) : first.fetch(input, init)
    }
    const serviceA = new RegistryService({
      config: serviceConfig,
      fetchImpl,
      kinds: ['opencode'],
      env: {},
      log: () => undefined,
    })
    const serviceB = new RegistryService({
      config: serviceConfig,
      fetchImpl,
      kinds: ['opencode'],
      env: {},
      log: () => undefined,
    })

    expect((await serviceB.adapterCatalog()).entries[0]?.manifest?.version).toBe('1.0.0')
    expect(serviceA.path()).toBe(serviceConfig.registriesPath)

    await serviceA.updateSource('official', { url: second.baseUrl })
    const future = new Date(Date.now() + 5_000)
    utimesSync(serviceConfig.registriesPath, future, future)

    expect((await serviceB.adapterCatalog()).entries[0]?.manifest?.version).toBe('2.0.0')
    expect((await serviceB.sources()).sources[0]?.url).toBe(second.baseUrl)
  })

  it('surfaces shared admin errors through the service methods', async () => {
    const fixture = adapterFixture('https://registry.test/v1', '1.0.0')
    const service = new RegistryService({
      config: config(tempDir(), { official: source(fixture.baseUrl) }),
      fetchImpl: fixture.fetch,
      kinds: ['opencode'],
      env: {},
      log: () => undefined,
    })

    await expect(service.addSource({ id: 'Bad Id', url: fixture.baseUrl })).rejects.toMatchObject({
      status: 400,
      code: 'invalid_registry_source',
    })
    await expect(service.checkSource('missing')).rejects.toMatchObject({
      status: 404,
      code: 'registry_source_not_found',
    })
    const listed = await service.sources()
    expect(listed.provider).toBe('clara')
    expect(listed.sources[0]).toMatchObject({ id: 'official', status: 'unsigned' })
  })
})
