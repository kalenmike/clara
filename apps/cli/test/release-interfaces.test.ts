import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegistryCandidate, RegistrySet } from '@clara/registry'

const mocks = vi.hoisted(() => ({
  installDesktop: vi.fn(),
  installTui: vi.fn(),
}))

vi.mock('../src/release/desktop.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/release/desktop.ts')>()
  return {
    ...actual,
    desktopPlatformKey: () => 'linux-x64',
    installDesktop: mocks.installDesktop,
  }
})

vi.mock('../src/release/tui.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/release/tui.ts')>()
  return {
    ...actual,
    tuiPlatformKey: () => 'linux-x64',
    installTui: mocks.installTui,
  }
})

import {
  installDesktopCandidate,
  installInterfaceCandidate,
  resolveInterfaceCandidate,
} from '../src/release/interfaces.ts'

const saved = {
  config: process.env.CLARA_CONFIG_DIR,
  data: process.env.CLARA_DATA_DIR,
  cache: process.env.CLARA_CACHE_DIR,
}
let dir: string

function candidate(
  kind: 'desktop' | 'tui',
  version = '2.0.0',
  source = 'dev',
  sourceUrl = 'https://dev.example.test/v1'
): RegistryCandidate {
  const artifact = {
    url:
      kind === 'desktop'
        ? 'https://cdn.example.test/Clara_2.0.0_amd64.AppImage'
        : 'https://cdn.example.test/clara-tui-linux-x64',
    sha256: 'a'.repeat(64),
    size: 123,
  }
  return {
    source,
    provider: 'clara',
    section: 'interfaces',
    product: kind,
    version,
    priority: 1000,
    trusted: true,
    signed: true,
    stale: false,
    fromCache: false,
    sourceUrl,
    package: {
      schemaVersion: 1,
      section: 'interfaces',
      provider: 'clara',
      product: kind,
      name: kind === 'desktop' ? 'Clara Desktop' : 'Clara Terminal',
      latest: version,
      versions: {},
    },
    manifest: {
      schemaVersion: 1,
      section: 'interfaces',
      provider: 'clara',
      product: kind,
      version,
      artifacts: { 'linux-x64': artifact },
    },
    manifestUrl: `${sourceUrl}/interfaces/${kind}/${version}.json`,
    artifacts: { 'linux-x64': artifact },
    artifact,
    target: 'linux-x64',
    themes: [],
    plugins: [],
    matchedPlugins: [],
    selected: true,
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-interfaces-release-'))
  process.env.CLARA_CONFIG_DIR = join(dir, 'config')
  process.env.CLARA_DATA_DIR = join(dir, 'data')
  process.env.CLARA_CACHE_DIR = join(dir, 'cache')
  vi.clearAllMocks()
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  restore('CLARA_CONFIG_DIR', saved.config)
  restore('CLARA_DATA_DIR', saved.data)
  restore('CLARA_CACHE_DIR', saved.cache)
})

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

describe('interface install wrappers', () => {
  it('passes desktop registry provenance through to installDesktop', async () => {
    const value = candidate('desktop')
    mocks.installDesktop.mockResolvedValue({
      schemaVersion: 1,
      version: '2.0.0',
      platform: 'linux-x64',
      installedAt: '2026-01-01T00:00:00.000Z',
      path: '/data/clara-desktop',
      type: 'appimage',
      registryId: 'dev',
      registryUrl: 'https://dev.example.test/v1',
    })

    const info = await installDesktopCandidate(value, { binDir: '/tmp/clara-bin' })
    expect(info).toMatchObject({
      version: '2.0.0',
      path: '/data/clara-desktop',
      registryId: 'dev',
      registryUrl: 'https://dev.example.test/v1',
    })
    expect(mocks.installDesktop).toHaveBeenCalledWith(
      expect.objectContaining({
        version: '2.0.0',
        artifact: expect.objectContaining({
          url: 'https://cdn.example.test/Clara_2.0.0_amd64.AppImage',
          sha256: 'a'.repeat(64),
          size: 123,
        }),
        cacheDir: join(dir, 'cache'),
        dataDir: join(dir, 'data'),
        configDir: join(dir, 'config'),
        binDir: '/tmp/clara-bin',
        registryId: 'dev',
        registryUrl: 'https://dev.example.test/v1',
      })
    )
  })

  it('passes terminal registry provenance through to installTui', async () => {
    const value = candidate('tui')
    mocks.installTui.mockResolvedValue({
      schemaVersion: 1,
      version: '2.0.0',
      platform: 'linux-x64',
      installedAt: '2026-01-01T00:00:00.000Z',
      path: '/data/tui/2.0.0/clara-tui',
      link: '/tmp/clara-bin/clara-tui',
      registryId: 'dev',
      registryUrl: 'https://dev.example.test/v1',
    })

    const info = await installInterfaceCandidate('tui', value, { binDir: '/tmp/clara-bin' })
    expect(info).toMatchObject({
      version: '2.0.0',
      path: '/data/tui/2.0.0/clara-tui',
      registryId: 'dev',
      registryUrl: 'https://dev.example.test/v1',
    })
    expect(mocks.installTui).toHaveBeenCalledWith(
      expect.objectContaining({
        version: '2.0.0',
        artifact: expect.objectContaining({
          url: 'https://cdn.example.test/clara-tui-linux-x64',
        }),
        cacheDir: join(dir, 'cache'),
        dataDir: join(dir, 'data'),
        configDir: join(dir, 'config'),
        binDir: '/tmp/clara-bin',
        registryId: 'dev',
        registryUrl: 'https://dev.example.test/v1',
      })
    )
  })

  it('uses the priority winner for installs and the newest candidate for updates', async () => {
    const priority = candidate('tui', '1.5.0', 'official', 'https://official.example.test/v1')
    const newer = candidate('tui', '2.0.0', 'custom', 'https://custom.example.test/v1')
    const set = {
      resolve: async () => ({
        candidate: priority,
        candidates: [priority, newer],
      }),
    } as unknown as RegistrySet
    expect((await resolveInterfaceCandidate('tui', { set })).candidate.version).toBe('1.5.0')
    expect((await resolveInterfaceCandidate('tui', { set, latest: true })).candidate.version).toBe(
      '2.0.0'
    )
  })

  it('rejects combining a base URL with a registry id', async () => {
    await expect(
      resolveInterfaceCandidate('desktop', {
        registryId: 'dev',
        baseUrl: 'https://mirror.example.test/v1',
      })
    ).rejects.toThrow('--base-url and --registry cannot be combined.')
  })

  it('installs a resolved desktop candidate through the shared dispatcher', async () => {
    const value = candidate('desktop')
    mocks.installDesktop.mockResolvedValue({
      schemaVersion: 1,
      version: '2.0.0',
      platform: 'linux-x64',
      installedAt: '2026-01-01T00:00:00.000Z',
      path: '/data/clara-desktop',
      type: 'appimage',
    })
    await installInterfaceCandidate('desktop', value, { binDir: '/tmp/clara-bin' })
    expect(mocks.installDesktop).toHaveBeenCalledWith(
      expect.objectContaining({ registryId: 'dev', registryUrl: 'https://dev.example.test/v1' })
    )
    expect(mocks.installTui).not.toHaveBeenCalled()
  })
})
