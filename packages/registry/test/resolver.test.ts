import { describe, expect, it } from 'vitest'
import { RegistrySet, latestCandidate } from '../src/resolver.ts'
import type { RegistryConfig, RegistrySourceConfig } from '../src/config.ts'
import { publishRegistry, RegistryFixture } from './fixture.ts'

function config(
  sources: Record<string, { fixture: RegistryFixture; source?: Partial<RegistrySourceConfig> }>
): RegistryConfig {
  const registries: Record<string, RegistrySourceConfig> = {}
  for (const [id, entry] of Object.entries(sources)) {
    registries[id] = {
      url: entry.fixture.baseUrl,
      priority: 100,
      trusted: true,
      enabled: true,
      publicKey: entry.fixture.publicPem,
      ...entry.source,
    }
  }
  return { schemaVersion: 1, registries }
}

function basicFixture(version = '1.0.0', baseUrl?: string): RegistryFixture {
  const registry = new RegistryFixture(baseUrl)
  publishRegistry(registry, [
    {
      section: 'core',
      product: 'theme-default',
      version,
      artifacts: { 'linux-x64': 'core' },
    },
    {
      section: 'adapters',
      provider: 'clara',
      product: 'opencode',
      version,
      artifacts: { 'linux-x64': 'adapter', 'darwin-arm64': 'adapter-mac' },
      install: '#!/bin/sh\necho install\n',
    },
  ])
  return registry
}

describe('RegistrySet', () => {
  it('resolves section/product, provider/section/product, registry/... and bare products', async () => {
    const registry = basicFixture()
    const set = new RegistrySet({
      config: config({ official: { fixture: registry } }),
      fetchImpl: registry.fetch,
      target: 'linux-x64',
    })

    const provider = await set.resolve('clara/adapters/opencode')
    expect(provider.candidate?.source).toBe('official')
    expect(provider.candidate?.section).toBe('adapters')
    expect(provider.candidate?.artifact?.url).toContain('1.0.0/linux-x64')
    expect(provider.candidate?.signed).toBe(true)

    const qualified = await set.resolve('official/clara/adapters/opencode')
    expect(qualified.candidate?.source).toBe('official')

    const core = await set.resolve('core/theme-default')
    expect(core.candidate?.provider).toBeUndefined()
    expect((await set.fetchArtifact(core.candidate!)).bytes.toString()).toBe('core')

    const bare = await set.resolve('opencode')
    expect(bare.ambiguous).toBe(false)
    expect(bare.candidate?.product).toBe('opencode')

    const status = await set.status()
    expect(status[0]?.status).toBe('ok')
    expect(status[0]?.counts.packages).toBe(2)
    expect(status[0]?.counts.versions).toBe(2)
  })

  it('downloads artifacts, install scripts, themes, and plugins with verified hashes', async () => {
    const registry = new RegistryFixture()
    publishRegistry(registry, [
      {
        section: 'themes',
        provider: 'clara',
        product: 'night',
        themes: [{ file: 'night.json', content: '{"name":"Night"}', id: 'night', variant: 'dark' }],
      },
      {
        section: 'plugins',
        provider: 'clara',
        product: 'notify',
        plugins: [
          { id: 'notify-linux', target: 'linux-x64', content: 'plugin linux' },
          { id: 'notify-mac', target: 'darwin-arm64', content: 'plugin mac' },
        ],
      },
      {
        section: 'adapters',
        provider: 'clara',
        product: 'opencode',
        artifacts: { 'linux-x64': 'adapter' },
        install: '#!/bin/sh\n',
      },
    ])
    const set = new RegistrySet({
      config: config({ official: { fixture: registry } }),
      fetchImpl: registry.fetch,
      target: 'linux-x64',
    })

    const adapter = await set.resolve('clara/adapters/opencode')
    expect((await set.fetchArtifact(adapter.candidate!)).bytes.toString()).toBe('adapter')
    expect((await set.fetchInstallScript(adapter.candidate!)).bytes.toString()).toBe('#!/bin/sh\n')

    const theme = await set.resolve('clara/themes/night')
    expect(
      (await set.fetchTheme(theme.candidate!, theme.candidate!.themes[0]!)).bytes.toString()
    ).toBe('{"name":"Night"}')

    const plugin = await set.resolve('clara/plugins/notify')
    expect(plugin.candidate?.matchedPlugins).toHaveLength(1)
    expect(plugin.candidate?.matchedPlugins[0]?.target).toBe('linux-x64')
    expect(
      (
        await set.fetchPlugin(plugin.candidate!, plugin.candidate!.matchedPlugins[0]!)
      ).bytes.toString()
    ).toBe('plugin linux')
  })

  it('uses priority, then official, then source id as the tie-break', async () => {
    const official = basicFixture()
    const dev = basicFixture('1.0.0', 'https://dev.test/v1')
    const set = new RegistrySet({
      config: config({
        official: { fixture: official },
        dev: { fixture: dev, source: { priority: 200 } },
      }),
      fetchImpl: dev.fetch,
      target: 'linux-x64',
    })
    // Each client must read its own fixture, so give the official client that fetch.
    const clients = new Map<string, typeof fetch>([
      ['official', official.fetch],
      ['dev', dev.fetch],
    ])
    const switchable = new RegistrySet({
      config: config({
        official: { fixture: official },
        dev: { fixture: dev, source: { priority: 200 } },
      }),
      fetchImpl: async (input, init) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        return url === official.baseUrl || url.startsWith(`${official.baseUrl}/`)
          ? clients.get('official')!(input, init)
          : clients.get('dev')!(input, init)
      },
      target: 'linux-x64',
    })
    const high = await switchable.resolve('clara/adapters/opencode')
    expect(high.candidate?.source).toBe('dev')
    expect(high.shadowed).toHaveLength(1)
    expect(high.shadowed[0]?.candidate.source).toBe('official')
    expect(set.sourceIds).toEqual(['official', 'dev'])

    const tieOfficial = await switchable.resolve('clara/adapters/opencode', { target: 'linux-x64' })
    expect(tieOfficial.candidate?.source).toBe('dev')

    const officialTie = new RegistrySet({
      config: config({
        official: { fixture: official },
        dev: { fixture: dev, source: { priority: 100 } },
      }),
      fetchImpl: async (input, init) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        return url === official.baseUrl || url.startsWith(`${official.baseUrl}/`)
          ? official.fetch(input, init)
          : dev.fetch(input, init)
      },
      target: 'linux-x64',
    })
    const tied = await officialTie.resolve('clara/adapters/opencode')
    expect(tied.candidate?.source).toBe('official')
  })

  it('ignores clara packages from untrusted sources and allows trusted shadowing', async () => {
    const official = basicFixture()
    const untrusted = basicFixture('1.0.0', 'https://dev.test/v1')
    const ignored = new RegistrySet({
      config: config({
        official: { fixture: official },
        dev: { fixture: untrusted, source: { priority: 500, trusted: false } },
      }),
      fetchImpl: async (input, init) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        return url === official.baseUrl || url.startsWith(`${official.baseUrl}/`)
          ? official.fetch(input, init)
          : untrusted.fetch(input, init)
      },
      target: 'linux-x64',
    })
    const resolution = await ignored.resolve('clara/adapters/opencode')
    expect(resolution.candidate?.source).toBe('official')
    expect(resolution.ignored).toHaveLength(1)
    expect(resolution.ignored[0]?.reason).toBe('untrusted-provider-owner')

    const trusted = new RegistrySet({
      config: config({
        official: { fixture: official },
        dev: { fixture: untrusted, source: { priority: 500 } },
      }),
      fetchImpl: async (input, init) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        return url === official.baseUrl || url.startsWith(`${official.baseUrl}/`)
          ? official.fetch(input, init)
          : untrusted.fetch(input, init)
      },
      target: 'linux-x64',
    })
    const shadow = await trusted.resolve('clara/adapters/opencode')
    expect(shadow.candidate?.source).toBe('dev')
    expect(shadow.shadowed[0]?.candidate.source).toBe('official')
  })

  it('marks an unsigned custom source and still resolves it', async () => {
    const registry = basicFixture()
    const set = new RegistrySet({
      config: config({ dev: { fixture: registry, source: { publicKey: undefined } } }),
      fetchImpl: registry.fetch,
      target: 'linux-x64',
    })
    const status = await set.status()
    expect(status[0]?.status).toBe('unsigned')
    const resolution = await set.resolve('clara/adapters/opencode')
    expect(resolution.candidate?.signed).toBe(false)
  })

  it('tolerates missing sections and reports an absent package as empty', async () => {
    const registry = new RegistryFixture()
    publishRegistry(registry, [{ section: 'core', product: 'theme-default' }])
    const set = new RegistrySet({
      config: config({ official: { fixture: registry } }),
      fetchImpl: registry.fetch,
    })
    const themes = await set.resolve('clara/themes/night')
    expect(themes.candidates).toHaveLength(0)
    expect(themes.candidate).toBeUndefined()
    expect((await set.status())[0]?.status).toBe('ok')
  })

  it('flags bare product searches that span multiple coordinates', async () => {
    const registry = new RegistryFixture()
    publishRegistry(registry, [
      { section: 'core', product: 'tool' },
      { section: 'adapters', provider: 'clara', product: 'tool' },
    ])
    const set = new RegistrySet({
      config: config({ official: { fixture: registry } }),
      fetchImpl: registry.fetch,
    })
    const resolution = await set.resolve('tool')
    expect(resolution.ambiguous).toBe(true)
    expect(resolution.candidate).toBeUndefined()
    expect(resolution.coordinates).toHaveLength(2)
    expect(resolution.candidates).toHaveLength(2)
  })

  it('isolates a bad hash or signature to its own source', async () => {
    const good = basicFixture()
    const bad = basicFixture('1.0.0', 'https://bad.test/v1')
    bad.setJson('core/index.json', { schemaVersion: 1, section: 'core', packages: {} })
    bad.signature('index.json', new RegistryFixture().keyPair.privateKey)
    const set = new RegistrySet({
      config: config({
        official: { fixture: good },
        dev: { fixture: bad, source: { priority: 500 } },
      }),
      fetchImpl: async (input, init) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        return url === good.baseUrl || url.startsWith(`${good.baseUrl}/`)
          ? good.fetch(input, init)
          : bad.fetch(input, init)
      },
    })
    const status = await set.status()
    expect(status.map((entry) => entry.status).sort()).toEqual(['invalid', 'ok'])
    const resolution = await set.resolve('clara/adapters/opencode')
    expect(resolution.candidate?.source).toBe('official')
  })

  it('selects the newest version across enabled sources and breaks ties by priority', async () => {
    const official = basicFixture('1.0.0', 'https://official.test/v1')
    const custom = basicFixture('1.2.0', 'https://custom.test/v1')
    const fetchBoth = async (input: string | URL | Request, init?: RequestInit) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      return url === official.baseUrl || url.startsWith(`${official.baseUrl}/`)
        ? official.fetch(input, init)
        : custom.fetch(input, init)
    }
    const set = new RegistrySet({
      config: config({
        official: { fixture: official },
        custom: { fixture: custom, source: { priority: 10 } },
      }),
      fetchImpl: fetchBoth,
      target: 'linux-x64',
    })
    const resolution = await set.resolve('clara/adapters/opencode')
    expect(resolution.candidate?.source).toBe('official')
    expect(latestCandidate(resolution.candidates)).toMatchObject({
      source: 'custom',
      version: '1.2.0',
    })

    const tiedFixture = basicFixture('1.0.0', 'https://custom.test/v1')
    const tiedSet = new RegistrySet({
      config: config({
        official: { fixture: official },
        custom: { fixture: tiedFixture, source: { priority: 10 } },
      }),
      fetchImpl: async (input, init) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        return url === official.baseUrl || url.startsWith(`${official.baseUrl}/`)
          ? official.fetch(input, init)
          : tiedFixture.fetch(input, init)
      },
      target: 'linux-x64',
    })
    const tied = await tiedSet.resolve('clara/adapters/opencode')
    expect(latestCandidate(tied.candidates)?.source).toBe('official')
  })

  it('selects versions and validates requested version ranges', async () => {
    const registry = basicFixture('1.2.3')
    const set = new RegistrySet({
      config: config({ official: { fixture: registry } }),
      fetchImpl: registry.fetch,
    })
    const range = await set.resolve('clara/adapters/opencode', { version: '^1.0.0' })
    expect(range.candidate?.version).toBe('1.2.3')
    const missing = await set.resolve('clara/adapters/opencode', { version: '^2.0.0' })
    expect(missing.candidate).toBeUndefined()
  })
})

describe('RegistrySet catalog', () => {
  it('lists winning rows across every section and source', async () => {
    const official = new RegistryFixture('https://official.test/v1')
    publishRegistry(official, [
      { section: 'core', product: 'clara-core', version: '1.0.0' },
      { section: 'interfaces', provider: 'clara', product: 'web', version: '1.0.0' },
      {
        section: 'adapters',
        provider: 'clara',
        product: 'opencode',
        version: '1.0.0',
        description: 'Official adapter',
      },
      { section: 'plugins', provider: 'clara', product: 'notify', version: '1.0.0' },
      { section: 'themes', provider: 'clara', product: 'aurora', version: '1.0.0' },
    ])
    const dev = new RegistryFixture('https://dev.test/v1')
    publishRegistry(dev, [
      {
        section: 'adapters',
        provider: 'clara',
        product: 'opencode',
        version: '2.0.0',
        description: 'Dev adapter',
      },
    ])
    const set = new RegistrySet({
      config: config({
        official: { fixture: official },
        dev: { fixture: dev, source: { priority: 50 } },
      }),
      fetchImpl: async (input, init) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        return url === official.baseUrl || url.startsWith(`${official.baseUrl}/`)
          ? official.fetch(input, init)
          : dev.fetch(input, init)
      },
    })

    const entries = await set.catalog()
    expect(entries.map((entry) => `${entry.section}/${entry.product}`)).toEqual([
      'adapters/opencode',
      'core/clara-core',
      'interfaces/web',
      'plugins/notify',
      'themes/aurora',
    ])

    const adapter = entries.find((entry) => entry.product === 'opencode')!
    expect(adapter).toMatchObject({
      provider: 'clara',
      section: 'adapters',
      product: 'opencode',
      name: 'Opencode',
      description: 'Dev adapter',
      latestVersion: '2.0.0',
      versions: ['2.0.0'],
      sourceCount: 2,
    })
    expect(adapter.candidate.source).toBe('dev')
    expect(adapter.candidate.priority).toBe(50)

    const core = entries.find((entry) => entry.section === 'core')!
    expect(core.provider).toBeUndefined()
    expect(core.latestVersion).toBe('1.0.0')
    expect(core.versions).toEqual(['1.0.0'])
    expect(core.sourceCount).toBe(1)
    expect(core.candidate.provider).toBeUndefined()
  })
})
