import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_MAX_DOCUMENT_BYTES,
  RegistryFetchError,
  RegistrySourceClient,
} from '../src/client.ts'
import type { RegistrySource, RegistrySourceConfig } from '../src/config.ts'
import { RegistryHashError, RegistrySignatureError } from '../src/verify.ts'
import type { RegistryArtifact, RegistryVersionManifest } from '../src/types.ts'
import { publishRegistry, RegistryFixture } from './fixture.ts'

const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-registry-cache-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function source(
  fixture: RegistryFixture,
  overrides: Partial<RegistrySourceConfig> = {}
): RegistrySource {
  return {
    id: 'official',
    url: fixture.baseUrl,
    priority: 100,
    trusted: true,
    enabled: true,
    publicKey: fixture.publicPem,
    ...overrides,
  }
}

function fixture(): RegistryFixture {
  const value = new RegistryFixture()
  publishRegistry(value, [
    {
      section: 'core',
      product: 'theme-default',
      artifacts: { 'linux-x64': 'core artifact' },
    },
    {
      section: 'adapters',
      provider: 'clara',
      product: 'opencode',
      artifacts: { 'linux-x64': 'adapter artifact' },
      install: '#!/bin/sh\necho install\n',
    },
  ])
  return value
}

describe('registry source client', () => {
  it('fetches and verifies signed master and core indexes, then serves from cache', async () => {
    const registry = fixture()
    const client = new RegistrySourceClient({ source: source(registry), fetchImpl: registry.fetch })
    const master = await client.fetchMasterIndex()
    expect(master.signed).toBe(true)
    expect(master.verified).toBe(true)
    expect(master.value.sections.core).toBeDefined()

    const coreRef = master.value.sections.core!
    const core = await client.fetchSectionIndex(coreRef, master.url, { signed: true })
    expect(core.value.section).toBe('core')
    expect(core.signed).toBe(true)

    const requests = registry.requests.length
    await client.fetchMasterIndex()
    await client.fetchSectionIndex(coreRef, master.url, { signed: true })
    expect(registry.requests).toHaveLength(requests)
  })

  it('accepts a base64 SPKI public key', async () => {
    const registry = fixture()
    const client = new RegistrySourceClient({
      source: source(registry, { publicKey: registry.publicBase64 }),
      fetchImpl: registry.fetch,
    })
    const master = await client.fetchMasterIndex()
    expect(master.signed).toBe(true)
    expect(master.verified).toBe(true)
  })

  it('marks an unsigned source as unsigned without fetching a signature', async () => {
    const registry = fixture()
    const client = new RegistrySourceClient({
      source: source(registry, { publicKey: undefined }),
      fetchImpl: registry.fetch,
    })
    const master = await client.fetchMasterIndex()
    expect(master.signed).toBe(false)
    expect(registry.requests).toHaveLength(1)
    expect((await client.health()).status).toBe('unsigned')
  })

  it('rejects a bad child hash', async () => {
    const registry = fixture()
    const client = new RegistrySourceClient({ source: source(registry), fetchImpl: registry.fetch })
    const master = await client.fetchMasterIndex()
    registry.setJson('core/index.json', {
      schemaVersion: 1,
      section: 'core',
      packages: {},
    })
    await expect(
      client.fetchSectionIndex(master.value.sections.core!, master.url, { signed: true })
    ).rejects.toBeInstanceOf(RegistryHashError)
  })

  it('rejects a bad signature', async () => {
    const registry = fixture()
    const client = new RegistrySourceClient({ source: source(registry), fetchImpl: registry.fetch })
    const other = generateKeyPairSync('ed25519')
    registry.signature('index.json', other.privateKey)
    await expect(client.fetchMasterIndex()).rejects.toBeInstanceOf(RegistrySignatureError)
  })

  it('reports unreachable and invalid sources', async () => {
    const missing = new RegistrySourceClient({
      source: { ...source(new RegistryFixture()), id: 'missing' },
      fetchImpl: async () => new Response('nope', { status: 503 }),
    })
    expect((await missing.health()).status).toBe('invalid')

    const offline = new RegistrySourceClient({
      source: { ...source(new RegistryFixture()), id: 'offline' },
      fetchImpl: async () => {
        throw new Error('offline')
      },
    })
    const health = await offline.health()
    expect(health.status).toBe('unreachable')
    expect(health.errors[0]).toMatch(/Could not reach/)
  })

  it('uses the optional disk cache for a new client', async () => {
    const registry = fixture()
    const cacheDir = tempDir()
    const first = new RegistrySourceClient({
      source: source(registry),
      fetchImpl: registry.fetch,
      cacheDir,
    })
    await first.fetchMasterIndex()
    const requests = registry.requests.length
    const second = new RegistrySourceClient({
      source: source(registry),
      fetchImpl: registry.fetch,
      cacheDir,
    })
    const master = await second.fetchMasterIndex()
    expect(master.fromCache).toBe(true)
    expect(registry.requests).toHaveLength(requests)
  })

  it('serves stale cache only when allowed and the network fails', async () => {
    const registry = fixture()
    const cacheDir = tempDir()
    const first = new RegistrySourceClient({
      source: source(registry),
      fetchImpl: registry.fetch,
      cacheDir,
      cacheTtlMs: 1,
    })
    await first.fetchMasterIndex()
    const offline = new RegistrySourceClient({
      source: source(registry),
      fetchImpl: async () => {
        throw new Error('offline')
      },
      cacheDir,
      cacheTtlMs: 1,
      allowStale: true,
      now: () => Date.now() + 60_000,
    })
    const health = await offline.health()
    expect(health.status).toBe('stale')
    expect(health.stale).toBe(true)
  })

  it('refetches after the cache TTL and verifies artifacts on download', async () => {
    const registry = fixture()
    const client = new RegistrySourceClient({
      source: source(registry),
      fetchImpl: registry.fetch,
      cacheTtlMs: 0,
    })
    await client.fetchMasterIndex()
    const requests = registry.requests.length
    await client.fetchMasterIndex()
    expect(registry.requests.length).toBeGreaterThan(requests)

    const version = JSON.parse(
      registry.bytes('core/theme-default/1.0.0.json').toString()
    ) as RegistryVersionManifest
    const artifact = version.artifacts?.['linux-x64'] as RegistryArtifact
    const file = await client.fetchArtifact(
      artifact,
      `${registry.baseUrl}/core/theme-default/1.0.0.json`
    )
    expect(file.bytes.toString()).toBe('core artifact')
    expect(file.bytes).toHaveLength(artifact.size)

    registry.writeFile('core/theme-default/1.0.0/linux-x64', 'tampered')
    await expect(
      client.fetchArtifact(artifact, `${registry.baseUrl}/core/theme-default/1.0.0.json`)
    ).rejects.toBeInstanceOf(RegistryHashError)
  })

  it('enforces document size limits', async () => {
    const registry = fixture()
    const client = new RegistrySourceClient({
      source: source(registry),
      fetchImpl: registry.fetch,
      maxDocumentBytes: DEFAULT_MAX_DOCUMENT_BYTES,
    })
    expect(await client.fetchMasterIndex()).toBeDefined()
    const small = new RegistrySourceClient({
      source: source(registry),
      fetchImpl: registry.fetch,
      maxDocumentBytes: 10,
    })
    await expect(small.fetchMasterIndex()).rejects.toBeInstanceOf(RegistryFetchError)
  })
})
