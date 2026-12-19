import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import type { ServerConfig } from '../src/config.ts'
import type { RegistryService } from '../src/registry/registry-service.ts'
import { InstallService } from '../src/panel/install-service.ts'

const SHA = 'a'.repeat(64)
const REGISTRY = 'https://registry.test/v1'

function config(relay = true): ServerConfig {
  return {
    local: { host: '127.0.0.1', bindHost: '127.0.0.1', port: 8788 },
    ...(relay
      ? {
          relay: {
            url: 'wss://relay.example',
            room: 'room',
            agentToken: 'a'.repeat(32),
          },
        }
      : {}),
    pairingBaseUrl: 'https://clara.example',
    configDir: join(tmpdir(), 'clara-install'),
    configPath: join(tmpdir(), 'clara-install', 'server.json'),
    dataDir: join(tmpdir(), 'clara-install'),
    dbPath: join(tmpdir(), 'clara-install', 'clara.db'),
    registriesPath: join(tmpdir(), 'clara-install', 'config.json'),
    registries: [],
    registryCacheDir: join(tmpdir(), 'clara-install', 'cache', 'registry'),
    sources: {
      localHost: 'default',
      localBindHost: 'default',
      localPort: 'default',
      relayUrl: relay ? 'file' : 'none',
      relayRoom: relay ? 'file' : 'none',
      agentToken: relay ? 'file' : 'none',
      pairingBaseUrl: 'default',
    },
  }
}

const manifest = {
  schemaVersion: 1 as const,
  harness: 'opencode',
  version: '0.1.0-dev+abc1234',
  install: `${REGISTRY}/providers/clara/adapters/opencode/0.1.0/install.sh`,
  installSha256: SHA,
  artifacts: {
    'linux-x64': {
      url: `${REGISTRY}/providers/clara/adapters/opencode/0.1.0/linux-x64`,
      sha256: SHA,
    },
  },
}

function registry(overrides: Partial<RegistryService> = {}): RegistryService {
  return {
    adapterCatalog: async () => ({
      provider: 'clara' as const,
      checkedAt: new Date(0).toISOString(),
      sources: [],
      entries: [
        {
          kind: 'opencode',
          ok: true,
          checkedAt: new Date(0).toISOString(),
          registryId: 'official',
          provider: 'clara',
          sourceUrl: REGISTRY,
          priority: 100,
          trusted: true,
          signed: true,
          stale: false,
          manifestUrl: `${REGISTRY}/providers/clara/adapters/opencode/index.json`,
          manifest,
          candidates: [],
          shadowed: [],
          ignored: [],
        },
      ],
    }),
    resolveAdapter: async (kind: string, registryId?: string) => ({
      kind,
      registryId: registryId ?? 'official',
      provider: 'clara',
      sourceUrl: REGISTRY,
      manifestUrl: `${REGISTRY}/providers/clara/adapters/${kind}/index.json`,
      installUrl: manifest.install,
      manifest,
      candidate: {} as never,
    }),
    ...overrides,
  } as unknown as RegistryService
}

function service(
  overrides: Partial<ConstructorParameters<typeof InstallService>[0]> = {}
): InstallService {
  return new InstallService({
    config: config(),
    registry: registry(),
    log: () => {},
    ...overrides,
  })
}

describe('install service', () => {
  it('reports availability and registry entries', async () => {
    const available = await service().info()
    expect(available.enabled).toBe(true)
    expect(available.available).toBe(true)
    expect(available.registry.entries[0]?.ok).toBe(true)
  })

  it('resolves a chosen source manifest and builds the one-line command', async () => {
    const install = service()
    const resolved = await install.manifest('opencode', 'dev')
    expect(resolved.registryId).toBe('dev')
    expect(resolved.manifest.version).toBe(manifest.version)
    expect(install.command(resolved.manifest, 'clara-harness1_code', undefined, REGISTRY)).toBe(
      `curl -fsSL ${manifest.install} | CLARA_ADAPTER_REGISTRY_URL='${REGISTRY}' sh -s -- --pair clara-harness1_code`
    )
    expect(
      install.command(resolved.manifest, 'clara-harness1_code', 'http://127.0.0.1:4096', REGISTRY)
    ).toBe(
      `curl -fsSL ${manifest.install} | CLARA_ADAPTER_REGISTRY_URL='${REGISTRY}' sh -s -- --pair clara-harness1_code '--opencode-url' 'http://127.0.0.1:4096'`
    )
    expect(install.deepLink('clara-harness1_code')).toBe('clara://adapter?code=clara-harness1_code')
  })

  it('passes an optional harness path with the flag for that installer', () => {
    const install = service()
    expect(
      install.command(
        { ...manifest, harness: 'pi' },
        'clara-harness1_code',
        undefined,
        REGISTRY,
        '/opt/My Tools/pi'
      )
    ).toBe(
      `curl -fsSL ${manifest.install} | CLARA_ADAPTER_REGISTRY_URL='${REGISTRY}' sh -s -- --pair clara-harness1_code '--pi-path' '/opt/My Tools/pi'`
    )
    expect(
      install.command(
        { ...manifest, harness: 'claude' },
        'clara-harness1_code',
        undefined,
        REGISTRY,
        '/opt/My Tools/claude'
      )
    ).toBe(
      `curl -fsSL ${manifest.install} | CLARA_ADAPTER_REGISTRY_URL='${REGISTRY}' sh -s -- --pair clara-harness1_code '--claude-path' '/opt/My Tools/claude'`
    )
    expect(
      install.command(
        { ...manifest, harness: 'opencode' },
        'clara-harness1_code',
        undefined,
        REGISTRY,
        '/opt/opencode'
      )
    ).toBe(
      `curl -fsSL ${manifest.install} | CLARA_ADAPTER_REGISTRY_URL='${REGISTRY}' sh -s -- --pair clara-harness1_code`
    )
  })

  it('reports the installed adapter version and provenance next to the registry version', async () => {
    const info = await service({
      installedAdapter: (kind) =>
        kind === 'opencode'
          ? {
              version: '0.0.9',
              registryId: 'dev',
              provider: 'clara',
              sourceUrl: 'https://dev.test/v1',
            }
          : undefined,
    }).info()
    expect(info.registry.entries[0]?.installedVersion).toBe('0.0.9')
    expect(info.registry.entries[0]?.installedRegistryId).toBe('dev')
    expect(info.registry.entries[0]?.installedSourceUrl).toBe('https://dev.test/v1')
    expect(info.registry.entries[0]?.manifest?.version).toBe(manifest.version)

    const fallback = await service({
      installedAdapter: () => ({ version: '0.0.9' }),
    }).info()
    expect(fallback.registry.entries[0]?.installedRegistryId).toBe('official')
    expect(fallback.registry.entries[0]?.installedProvider).toBe('clara')

    const offline = await service({ installedAdapter: () => undefined }).info()
    expect(offline.registry.entries[0]?.installedVersion).toBeUndefined()
  })
})
