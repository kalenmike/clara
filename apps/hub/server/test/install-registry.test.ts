import { mkdtempSync, rmSync } from 'node:fs'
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
  const dir = mkdtempSync(join(tmpdir(), 'clara-registry-'))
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

describe('registry service adapters', () => {
  it('maps a verified adapter manifest and install script', async () => {
    const fixture = adapterFixture()
    const service = new RegistryService({
      config: config(tempDir(), { official: source(fixture.baseUrl) }),
      fetchImpl: fixture.fetch,
      kinds: ['opencode'],
      env: {},
    })

    const catalog = await service.adapterCatalog()
    expect(catalog.provider).toBe('clara')
    expect(catalog.sources[0]).toMatchObject({
      id: 'official',
      status: 'unsigned',
      signed: false,
    })
    const entry = catalog.entries[0]!
    expect(entry).toMatchObject({
      kind: 'opencode',
      ok: true,
      registryId: 'official',
      provider: 'clara',
      priority: 100,
      trusted: true,
      manifest: { schemaVersion: 1, harness: 'opencode', version: '1.2.3' },
    })
    expect(entry.manifest?.install).toBe(
      `${fixture.baseUrl}/providers/clara/adapters/opencode/1.2.3/install.sh`
    )
    expect(entry.manifest?.artifacts['linux-x64']?.url).toBe(
      `${fixture.baseUrl}/providers/clara/adapters/opencode/1.2.3/linux-x64`
    )
    expect(entry.candidates).toHaveLength(1)
  })

  it('reports an invalid signature and an unreachable source', async () => {
    const fixture = adapterFixture()
    const other = new RegistryFixture('https://other.test/v1')
    const invalid = new RegistryService({
      config: config(tempDir(), {
        official: source(fixture.baseUrl, { publicKey: other.publicBase64 }),
      }),
      fetchImpl: fixture.fetch,
      kinds: ['opencode'],
      env: {},
    })
    const invalidStatus = await invalid.sources()
    expect(invalidStatus.sources[0]).toMatchObject({ status: 'invalid' })
    expect(invalidStatus.sources[0]?.errors.length).toBeGreaterThan(0)

    const unreachable = new RegistryService({
      config: config(tempDir(), { official: source('https://unreachable.test/v1') }),
      fetchImpl: (async () => {
        throw new TypeError('fetch failed')
      }) as typeof fetch,
      kinds: ['opencode'],
      env: {},
    })
    const down = await unreachable.adapterCatalog()
    expect(down.sources[0]).toMatchObject({ status: 'unreachable' })
    expect(down.entries[0]?.ok).toBe(false)
  })

  it('resolves the newest adapter candidate across sources regardless of priority', async () => {
    const official = adapterFixture('1.0.0', 'https://official.test/v1')
    const dev = adapterFixture('2.0.0', 'https://dev.test/v1')
    const service = new RegistryService({
      config: config(tempDir(), {
        official: source(official.baseUrl, { priority: 1_000 }),
        dev: source(dev.baseUrl, { priority: 100 }),
      }),
      fetchImpl: (input, init) => {
        const url = String(input)
        return url.startsWith(dev.baseUrl) ? dev.fetch(input, init) : official.fetch(input, init)
      },
      kinds: ['opencode'],
      env: {},
    })

    expect((await service.resolveAdapter('opencode')).manifest.version).toBe('1.0.0')
    const latest = await service.resolveLatestAdapter('opencode')
    expect(latest).toMatchObject({
      registryId: 'dev',
      provider: 'clara',
      sourceUrl: dev.baseUrl,
      manifest: { version: '2.0.0' },
    })
  })

  it('prefers higher priority and exposes shadowed candidates', async () => {
    const official = adapterFixture('1.0.0', 'https://official.test/v1')
    const dev = adapterFixture('2.0.0', 'https://dev.test/v1')
    const service = new RegistryService({
      config: config(tempDir(), {
        official: source(official.baseUrl, { priority: 100 }),
        dev: source(dev.baseUrl, { priority: 1_000 }),
      }),
      fetchImpl: (input, init) => {
        const url = String(input)
        return url.startsWith(dev.baseUrl) ? dev.fetch(input, init) : official.fetch(input, init)
      },
      kinds: ['opencode'],
      env: {},
    })

    const catalog = await service.adapterCatalog()
    const entry = catalog.entries[0]!
    expect(entry.registryId).toBe('dev')
    expect(entry.manifest?.version).toBe('2.0.0')
    expect(entry.candidates.map((candidate) => candidate.registryId)).toEqual(['dev', 'official'])
    const shadowed = entry.candidates.find((candidate) => candidate.registryId === 'official')
    expect(shadowed?.selected).toBe(false)
    expect(shadowed?.shadowedBy).toEqual({ registryId: 'dev', version: '2.0.0' })

    const chosen = await service.resolveAdapter('opencode', 'official')
    expect(chosen.registryId).toBe('official')
    expect(chosen.manifest.version).toBe('1.0.0')
  })

  it('ignores clara packages from an untrusted source', async () => {
    const official = adapterFixture('1.0.0', 'https://official.test/v1')
    const dev = adapterFixture('2.0.0', 'https://dev.test/v1')
    const service = new RegistryService({
      config: config(tempDir(), {
        official: source(official.baseUrl, { priority: 100, trusted: true }),
        dev: source(dev.baseUrl, { priority: 1_000, trusted: false }),
      }),
      fetchImpl: (input, init) => {
        const url = String(input)
        return url.startsWith(dev.baseUrl) ? dev.fetch(input, init) : official.fetch(input, init)
      },
      kinds: ['opencode'],
      env: {},
    })

    const catalog = await service.adapterCatalog()
    const entry = catalog.entries[0]!
    expect(entry.registryId).toBe('official')
    expect(entry.manifest?.version).toBe('1.0.0')
    expect((await service.resolveLatestAdapter('opencode')).manifest.version).toBe('1.0.0')
    expect(entry.ignored).toEqual([
      expect.objectContaining({
        registryId: 'dev',
        provider: 'clara',
        reason: 'untrusted-provider-owner',
      }),
    ])
    await expect(service.resolveAdapter('opencode', 'dev')).rejects.toMatchObject({
      status: 409,
      code: 'registry_source_untrusted',
    })
  })
})

describe('registry service sources', () => {
  it('adds, checks, updates, and deletes a source through the shared config', async () => {
    const fixture = adapterFixture()
    const dir = tempDir()
    const service = new RegistryService({
      config: config(dir, { official: source(fixture.baseUrl) }),
      fetchImpl: fixture.fetch,
      kinds: ['opencode'],
      env: {},
    })

    const added = await service.addSource({
      id: 'dev',
      url: fixture.baseUrl,
      priority: 1_000,
      trusted: true,
    })
    expect(added.sources.map((entry) => entry.id)).toEqual(['official', 'dev'])
    expect(added.sources[1]).toMatchObject({ id: 'dev', priority: 1_000, enabled: true })

    const checked = await service.checkSource('dev')
    expect(checked).toMatchObject({ id: 'dev', status: 'unsigned' })

    const updated = await service.updateSource('dev', { priority: 50, trusted: false })
    expect(updated.sources[1]).toMatchObject({ priority: 50, trusted: false })

    const deleted = await service.deleteSource('dev')
    expect(deleted.sources.map((entry) => entry.id)).toEqual(['official'])
  })

  it('reloads the source list when config.json changes', async () => {
    const first = adapterFixture('1.0.0', 'https://first.test/v1')
    const second = adapterFixture('2.0.0', 'https://second.test/v1')
    const dir = tempDir()
    const serviceConfig = config(dir, { official: source(first.baseUrl) })
    const service = new RegistryService({
      config: serviceConfig,
      fetchImpl: (input, init) => {
        const url = String(input)
        return url.startsWith(second.baseUrl) ? second.fetch(input, init) : first.fetch(input, init)
      },
      kinds: ['opencode'],
      env: {},
    })

    expect((await service.adapterCatalog()).entries[0]?.manifest?.version).toBe('1.0.0')

    const next = defaultRegistryConfig()
    next.registries = { official: source(second.baseUrl) }
    writeRegistryConfig(next, { path: serviceConfig.registriesPath })

    expect((await service.adapterCatalog()).entries[0]?.manifest?.version).toBe('2.0.0')
  })

  it('injects the official public key from the environment and reports a signed source', async () => {
    const fixture = adapterFixture()
    const service = new RegistryService({
      config: config(tempDir(), { official: source(fixture.baseUrl) }),
      fetchImpl: fixture.fetch,
      kinds: ['opencode'],
      env: { CLARA_RELEASE_PUBLIC_KEY: fixture.publicBase64 },
    })

    const catalog = await service.adapterCatalog()
    expect(catalog.sources[0]).toMatchObject({
      id: 'official',
      status: 'ok',
      signed: true,
      publicKeyConfigured: true,
    })
  })

  it('reads the baked public key when no service env is passed', async () => {
    const fixture = adapterFixture()
    const previous = process.env.CLARA_RELEASE_PUBLIC_KEY
    process.env.CLARA_RELEASE_PUBLIC_KEY = fixture.publicBase64
    try {
      const service = new RegistryService({
        config: config(tempDir(), { official: source(fixture.baseUrl) }),
        fetchImpl: fixture.fetch,
        kinds: ['opencode'],
      })

      const catalog = await service.adapterCatalog()
      expect(catalog.sources[0]).toMatchObject({
        id: 'official',
        status: 'ok',
        signed: true,
        publicKeyConfigured: true,
      })
    } finally {
      if (previous === undefined) delete process.env.CLARA_RELEASE_PUBLIC_KEY
      else process.env.CLARA_RELEASE_PUBLIC_KEY = previous
    }
  })

  it('rejects adding a duplicate or deleting the last source', async () => {
    const fixture = adapterFixture()
    const service = new RegistryService({
      config: config(tempDir(), { official: source(fixture.baseUrl) }),
      fetchImpl: fixture.fetch,
      kinds: ['opencode'],
      env: {},
    })

    await expect(service.addSource({ id: 'official', url: fixture.baseUrl })).rejects.toMatchObject(
      {
        status: 409,
      }
    )
    await expect(service.deleteSource('official')).rejects.toMatchObject({ status: 400 })
  })
})

describe('registry service themes', () => {
  const theme = JSON.stringify({ id: 'aurora', name: 'Aurora', colors: { background: '#000' } })

  function themeFixture(): RegistryFixture {
    const fixture = new RegistryFixture()
    publishRegistry(fixture, [
      {
        section: 'themes',
        provider: 'clara',
        product: 'aurora',
        version: '1.0.0',
        themes: [{ file: 'aurora.json', content: theme, id: 'aurora', name: 'Aurora' }],
      },
    ])
    return fixture
  }

  it('lists verified theme files and serves the chosen bytes', async () => {
    const fixture = themeFixture()
    const service = new RegistryService({
      config: config(tempDir(), { official: source(fixture.baseUrl) }),
      fetchImpl: fixture.fetch,
      kinds: ['opencode'],
      env: {},
    })

    const catalog = await service.themeCatalog()
    expect(catalog.themes).toHaveLength(1)
    expect(catalog.themes[0]).toMatchObject({
      registryId: 'official',
      provider: 'clara',
      product: 'aurora',
      version: '1.0.0',
      id: 'aurora',
      selected: true,
    })

    const file = await service.themeFile({
      registryId: 'official',
      provider: 'clara',
      product: 'aurora',
      version: '1.0.0',
      file: catalog.themes[0]!.file,
    })
    expect(file.contentType).toBe('application/json; charset=utf-8')
    expect(file.bytes.toString('utf8')).toBe(theme)
  })
})

describe('registry service catalog', () => {
  it('lists the newest package version even from a lower-priority source', async () => {
    const theme = JSON.stringify({ id: 'aurora', name: 'Aurora', colors: { background: '#000' } })
    const official = new RegistryFixture('https://official.test/v1')
    publishRegistry(official, [
      { section: 'core', product: 'clara-core', version: '1.0.0' },
      { section: 'interfaces', provider: 'clara', product: 'web', version: '1.0.0' },
      {
        section: 'adapters',
        provider: 'clara',
        product: 'opencode',
        version: '1.0.0',
        artifacts: { 'linux-x64': 'adapter-binary' },
        install: '#!/bin/sh\necho install\n',
      },
      {
        section: 'plugins',
        provider: 'clara',
        product: 'notify',
        version: '1.0.0',
        plugins: [{ id: 'notify-linux', target: 'linux-x64', content: 'plugin linux' }],
      },
      {
        section: 'themes',
        provider: 'clara',
        product: 'aurora',
        version: '1.0.0',
        themes: [{ file: 'aurora.json', content: theme, id: 'aurora', name: 'Aurora' }],
      },
    ])
    const dev = new RegistryFixture('https://dev.test/v1')
    publishRegistry(dev, [
      {
        section: 'adapters',
        provider: 'clara',
        product: 'opencode',
        version: '9.9.9',
        artifacts: { 'linux-x64': 'dev-adapter' },
        install: '#!/bin/sh\necho dev\n',
      },
    ])
    const service = new RegistryService({
      config: config(tempDir(), {
        official: source(official.baseUrl, { priority: 1_000 }),
        dev: source(dev.baseUrl, { priority: 100 }),
      }),
      fetchImpl: (input, init) => {
        const url = String(input)
        return url.startsWith(dev.baseUrl) ? dev.fetch(input, init) : official.fetch(input, init)
      },
      kinds: ['opencode'],
      env: {},
    })

    const catalog = await service.catalog()
    expect(catalog.provider).toBe('clara')
    expect(catalog.checkedAt).toBeTruthy()
    expect(catalog.sources.map((entry) => entry.id)).toEqual(['official', 'dev'])
    expect(catalog.packages.map((entry) => `${entry.section}/${entry.product}`)).toEqual([
      'adapters/opencode',
      'core/clara-core',
      'interfaces/web',
      'plugins/notify',
      'themes/aurora',
    ])

    const adapter = catalog.packages.find((entry) => entry.product === 'opencode')!
    expect(adapter).toMatchObject({
      registryId: 'dev',
      provider: 'clara',
      section: 'adapters',
      product: 'opencode',
      name: 'Opencode',
      latestVersion: '9.9.9',
      versions: ['9.9.9'],
      sourceCount: 2,
      priority: 100,
      trusted: true,
      signed: false,
      stale: false,
    })

    const core = catalog.packages.find((entry) => entry.section === 'core')!
    expect(core.provider).toBeUndefined()
    expect(core).toMatchObject({
      registryId: 'official',
      product: 'clara-core',
      latestVersion: '1.0.0',
      sourceCount: 1,
    })

    const themeRow = catalog.packages.find((entry) => entry.section === 'themes')!
    expect(themeRow).toMatchObject({
      registryId: 'official',
      provider: 'clara',
      product: 'aurora',
      latestVersion: '1.0.0',
    })
  })
})
