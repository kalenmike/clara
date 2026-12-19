import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  RegistryAdminError,
  RegistryConfigStore,
  RegistrySourceAdmin,
  defaultRegistryConfig,
  writeRegistryConfig,
  type RegistrySourceConfig,
} from '../src/index.ts'
import { RegistryFixture, publishRegistry } from './fixture.ts'

const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-registry-admin-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function source(url: string, overrides: Partial<RegistrySourceConfig> = {}): RegistrySourceConfig {
  return {
    url,
    priority: 100,
    trusted: true,
    enabled: true,
    ...overrides,
  }
}

function writeConfig(dir: string, registries: Record<string, RegistrySourceConfig>): string {
  const path = join(dir, 'config.json')
  const config = defaultRegistryConfig()
  config.registries = registries
  writeRegistryConfig(config, { path })
  return path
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

function admin(
  path: string,
  fetchImpl: typeof fetch,
  overrides: Partial<ConstructorParameters<typeof RegistrySourceAdmin>[0]> = {}
): RegistrySourceAdmin {
  return new RegistrySourceAdmin({
    path,
    cacheDir: join(dirname(path), 'cache'),
    env: {},
    fetchImpl,
    now: () => 1_000,
    ...overrides,
  })
}

describe('registry config store', () => {
  it('caches a snapshot until the file revision changes', () => {
    const dir = tempDir()
    const path = writeConfig(dir, { official: source('https://registry.test/v1') })
    let now = 10
    const store = new RegistryConfigStore({ path, env: {}, now: () => now })

    const first = store.read()
    expect(first.loadedAt).toBe(10)
    now = 20
    expect(store.read()).toBe(first)

    const second = new RegistryConfigStore({ path, env: {}, now: () => now })
    second.update((config) => {
      config.registries.dev = source('http://127.0.0.1:8799', { priority: 1_000 })
    })
    const reloaded = store.read()
    expect(reloaded).not.toBe(first)
    expect(reloaded.sources.map((entry) => entry.id)).toEqual(['official', 'dev'])
    expect(reloaded.loadedAt).toBe(20)
  })

  it('detects a same-size rewrite after the file mtime changes', () => {
    const dir = tempDir()
    const path = writeConfig(dir, {
      official: source('https://registry.test/v1', { priority: 100 }),
    })
    const store = new RegistryConfigStore({ path, env: {}, now: () => 10 })

    expect(store.read().config.registries.official?.priority).toBe(100)
    const edited = JSON.parse(readFileSync(path, 'utf8')) as {
      registries: { official: { priority: number } }
    }
    edited.registries.official.priority = 200
    writeFileSync(path, `${JSON.stringify(edited, null, 2)}\n`, { mode: 0o600 })
    const future = new Date(Date.now() + 5_000)
    utimesSync(path, future, future)

    const reloaded = store.read()
    expect(reloaded.config.registries.official?.priority).toBe(200)
    expect(reloaded.sources[0]?.priority).toBe(200)
  })

  it('reports a broken config and keeps the last good snapshot', () => {
    const dir = tempDir()
    const path = writeConfig(dir, { official: source('https://registry.test/v1') })
    const store = new RegistryConfigStore({ path, env: {}, now: () => 10 })
    const good = store.read()
    expect(good.error).toBeUndefined()

    writeFileSync(path, '{', { mode: 0o600 })
    const future = new Date(Date.now() + 5_000)
    utimesSync(path, future, future)
    const broken = store.read()
    expect(broken.error).toContain('not valid JSON')
    expect(broken.config).toEqual(good.config)
    expect(broken.sources).toEqual(good.sources)
  })
})

describe('registry source admin', () => {
  it('lists sources with health, checks one, and mutates the shared config', async () => {
    const fixture = adapterFixture()
    const dir = tempDir()
    const path = writeConfig(dir, { official: source(fixture.baseUrl) })
    const registry = admin(path, fixture.fetch)

    const initial = await registry.sources()
    expect(initial.path).toBe(path)
    expect(initial.error).toBeUndefined()
    expect(initial.sources).toHaveLength(1)
    expect(initial.sources[0]).toMatchObject({
      id: 'official',
      url: fixture.baseUrl,
      priority: 100,
      trusted: true,
      enabled: true,
      publicKeyConfigured: false,
      status: 'unsigned',
      signed: false,
      verified: false,
      stale: false,
      errors: [],
    })
    expect(initial.sources[0]?.checkedAt).toBe(new Date(1_000).toISOString())
    expect(initial.sources[0]?.counts).toMatchObject({ packages: 1, versions: 1 })

    const added = await registry.addSource({
      id: 'dev',
      url: fixture.baseUrl,
      priority: 1_000,
      trusted: true,
    })
    expect(added.sources.map((entry) => entry.id)).toEqual(['official', 'dev'])
    expect(added.sources[1]).toMatchObject({
      id: 'dev',
      url: fixture.baseUrl,
      priority: 1_000,
      trusted: true,
      enabled: true,
      status: 'unsigned',
    })

    const checked = await registry.checkSource('dev')
    expect(checked).toMatchObject({ id: 'dev', status: 'unsigned' })

    const updated = await registry.updateSource('dev', { priority: 50, trusted: false })
    expect(updated.sources[1]).toMatchObject({ priority: 50, trusted: false })

    const disabled = await registry.updateSource('dev', { enabled: false })
    expect(disabled.sources[1]).toMatchObject({ enabled: false, status: 'disabled', errors: [] })
    expect(disabled.sources[1]?.checkedAt).toBeUndefined()

    const keyed = await registry.updateSource('dev', {
      enabled: true,
      publicKey: fixture.publicPem,
    })
    expect(keyed.sources[1]).toMatchObject({ publicKeyConfigured: true })
    const cleared = await registry.updateSource('dev', { publicKey: null })
    expect(cleared.sources[1]).toMatchObject({ publicKeyConfigured: false })

    const deleted = await registry.deleteSource('dev')
    expect(deleted.sources.map((entry) => entry.id)).toEqual(['official'])
  })

  it('rejects invalid source operations with structured errors', async () => {
    const fixture = adapterFixture()
    const dir = tempDir()
    const path = writeConfig(dir, { official: source(fixture.baseUrl) })
    const registry = admin(path, fixture.fetch)

    await expect(registry.addSource({ id: 'Bad Id', url: fixture.baseUrl })).rejects.toMatchObject({
      status: 400,
      code: 'invalid_registry_source',
    })
    await expect(
      registry.addSource({ id: 'official', url: fixture.baseUrl })
    ).rejects.toMatchObject({
      status: 409,
      code: 'registry_source_exists',
    })
    await expect(
      registry.addSource({ id: 'bad', url: 'http://example.test/v1' })
    ).rejects.toMatchObject({
      status: 400,
      code: 'invalid_registry_url',
    })
    await expect(
      registry.addSource({ id: 'bad', url: fixture.baseUrl, priority: 1.5 })
    ).rejects.toMatchObject({
      status: 400,
      code: 'invalid_registry_priority',
    })
    const badKey = registry.addSource({
      id: 'bad',
      url: fixture.baseUrl,
      publicKey: 'not-a-key',
    })
    await expect(badKey).rejects.toBeInstanceOf(RegistryAdminError)
    await expect(badKey).rejects.toMatchObject({
      status: 400,
      code: 'invalid_registry_public_key',
    })
    await expect(registry.updateSource('missing', { priority: 1 })).rejects.toMatchObject({
      status: 404,
      code: 'registry_source_not_found',
    })
    await expect(registry.updateSource('official', { priority: 1.5 })).rejects.toMatchObject({
      status: 400,
      code: 'invalid_registry_priority',
    })
    await expect(
      registry.updateSource('official', { url: 'http://example.test/v1' })
    ).rejects.toMatchObject({
      status: 400,
      code: 'invalid_registry_url',
    })
    await expect(registry.checkSource('missing')).rejects.toMatchObject({
      status: 404,
      code: 'registry_source_not_found',
    })
    await expect(registry.deleteSource('missing')).rejects.toMatchObject({
      status: 404,
      code: 'registry_source_not_found',
    })
    await expect(registry.deleteSource('official')).rejects.toMatchObject({
      status: 400,
      code: 'registry_source_required',
    })
  })

  it('reports unreachable and invalid signature health', async () => {
    const fixture = adapterFixture()
    const dir = tempDir()
    const unreachablePath = writeConfig(dir, { official: source('https://unreachable.test/v1') })
    const unreachable = admin(unreachablePath, async () => {
      throw new TypeError('fetch failed')
    })
    const down = await unreachable.sources()
    expect(down.sources[0]).toMatchObject({ id: 'official', status: 'unreachable' })
    expect(down.sources[0]?.errors.length).toBeGreaterThan(0)

    const other = new RegistryFixture('https://other.test/v1')
    const invalidDir = tempDir()
    const invalidPath = writeConfig(invalidDir, {
      official: source(fixture.baseUrl, { publicKey: other.publicBase64 }),
    })
    const invalid = admin(invalidPath, fixture.fetch)
    const checked = await invalid.sources()
    expect(checked.sources[0]).toMatchObject({ status: 'invalid' })
    expect(checked.sources[0]?.errors.length).toBeGreaterThan(0)
  })

  it('reloads config changes made through another store instance', async () => {
    const fixture = adapterFixture()
    const dir = tempDir()
    const path = writeConfig(dir, { official: source(fixture.baseUrl) })
    const registry = admin(path, fixture.fetch)
    expect((await registry.sources()).sources[0]?.url).toBe(fixture.baseUrl)

    const otherStore = new RegistryConfigStore({ path, env: {}, now: () => 2_000 })
    otherStore.update((config) => {
      config.registries.dev = source(fixture.baseUrl, { priority: 1_000 })
    })
    const future = new Date(Date.now() + 5_000)
    utimesSync(path, future, future)

    const reloaded = await registry.sources()
    expect(reloaded.sources.map((entry) => entry.id)).toEqual(['official', 'dev'])
    expect(reloaded.sources[1]?.url).toBe(fixture.baseUrl)
    expect(reloaded.sources[1]?.status).toBe('unsigned')
  })

  it('injects the official environment public key for verification', async () => {
    const fixture = adapterFixture()
    const dir = tempDir()
    const path = writeConfig(dir, { official: source(fixture.baseUrl) })
    const registry = admin(path, fixture.fetch, {
      env: { CLARA_RELEASE_PUBLIC_KEY: fixture.publicBase64 },
    })
    const result = await registry.sources()
    expect(result.sources[0]).toMatchObject({
      id: 'official',
      publicKeyConfigured: true,
      status: 'ok',
      signed: true,
      verified: true,
    })
  })
})
