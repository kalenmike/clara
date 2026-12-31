import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  RegistryCandidate,
  RegistryQuery,
  RegistryResolution,
  RegistryResolveOptions,
  RegistrySet,
} from '@clara/registry'
import type { UpgradeCheck, UpgradeEntry } from '../src/upgrades/types.ts'
import { readCliRegistryConfig, writeCliRegistryConfig } from '../src/registry/config.ts'
import { resolvePaths, type ClaraPaths } from '../src/paths.ts'
import { saveAdapterRecord } from '../src/adapters/state.ts'

const mocks = vi.hoisted(() => ({
  checkForUpdate: vi.fn(),
}))

vi.mock('@clara/release', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@clara/release')>()
  return { ...actual, checkForUpdate: mocks.checkForUpdate }
})

import {
  collectAdapterEntry,
  collectUpgradePlan,
  checkInterfaceUpgrade,
} from '../src/upgrades/plan.ts'
import { checkReport, componentLabel, publicCheck } from '../src/upgrades/types.ts'

const DEV_URL = 'http://127.0.0.1:8799/v1'
const saved = {
  config: process.env.CLARA_CONFIG_DIR,
  data: process.env.CLARA_DATA_DIR,
  cache: process.env.CLARA_CACHE_DIR,
}
let dir: string
let paths: ClaraPaths

function configureDev(): void {
  const config = readCliRegistryConfig()
  config.registries.dev = {
    url: DEV_URL,
    priority: 1000,
    trusted: true,
    enabled: true,
    publicKey: 'dev-key',
  }
  writeCliRegistryConfig(config)
}

function candidate(
  section: RegistryCandidate['section'],
  product: string,
  version: string,
  source = 'official',
  sourceUrl = 'https://registry.example.test/v1',
  priority = 100
): RegistryCandidate {
  const artifact = {
    url: `${sourceUrl}/${section}/${product}/${version}/artifact`,
    sha256: 'a'.repeat(64),
    size: 1,
  }
  const provider = section === 'core' ? {} : { provider: 'clara' }
  return {
    source,
    ...provider,
    section,
    product,
    version,
    priority,
    trusted: true,
    signed: true,
    stale: false,
    fromCache: false,
    sourceUrl,
    package: {
      schemaVersion: 1,
      section,
      ...provider,
      product,
      name: product,
      latest: version,
      versions: {},
    },
    manifest: {
      schemaVersion: 1,
      section,
      ...provider,
      product,
      version,
      artifacts: {},
    },
    manifestUrl: `${sourceUrl}/${section}/${product}/${version}.json`,
    artifacts: {},
    artifact,
    target: 'linux-x64',
    themes: [],
    plugins: [],
    matchedPlugins: [],
    selected: true,
  }
}

function resolution(
  value: RegistryCandidate | RegistryCandidate[],
  query: RegistryQuery
): RegistryResolution {
  const candidates = Array.isArray(value) ? value : [value]
  const selected = candidates[0]!
  return {
    query,
    queryText: [query.provider, query.section, query.product].filter(Boolean).join('/'),
    ambiguous: false,
    coordinates: [[query.section, query.product].filter(Boolean).join('/')],
    candidate: selected,
    selected,
    candidates,
    shadowed: [],
    ignored: [],
    sources: [...new Set(candidates.map((entry) => entry.source))],
  }
}

function emptyResolution(query: RegistryQuery): RegistryResolution {
  return {
    query,
    queryText: [query.provider, query.section, query.product].filter(Boolean).join('/'),
    ambiguous: false,
    coordinates: [],
    candidate: undefined,
    selected: undefined,
    candidates: [],
    shadowed: [],
    ignored: [],
    sources: [],
  }
}

type ResolveHandler = (
  query: RegistryQuery,
  options: RegistryResolveOptions
) =>
  | RegistryCandidate
  | RegistryCandidate[]
  | undefined
  | Promise<RegistryCandidate | RegistryCandidate[] | undefined>

function fakeSet(handler: ResolveHandler): {
  set: RegistrySet
  resolve: ReturnType<typeof vi.fn>
} {
  const resolve = vi.fn(
    async (input: RegistryQuery | string, options: RegistryResolveOptions = {}) => {
      const query = typeof input === 'string' ? { product: input } : input
      const found = await handler(query, options)
      return found ? resolution(found, query) : emptyResolution(query)
    }
  )
  return {
    set: {
      sourceIds: ['official', 'dev'],
      disabledSourceIds: [],
      resolve,
    } as unknown as RegistrySet,
    resolve,
  }
}

function writeDesktop(version: string): void {
  mkdirSync(paths.configDir, { recursive: true })
  mkdirSync(paths.dataDir, { recursive: true })
  const path = join(paths.dataDir, 'clara-desktop')
  writeFileSync(path, 'desktop')
  writeFileSync(
    join(paths.configDir, 'desktop.json'),
    JSON.stringify({
      schemaVersion: 1,
      version,
      platform: 'linux-x64',
      installedAt: '2026-01-01T00:00:00.000Z',
      path,
      type: 'appimage',
    })
  )
}

function writeTui(version: string): void {
  mkdirSync(paths.configDir, { recursive: true })
  writeFileSync(
    join(paths.configDir, 'tui.json'),
    JSON.stringify({
      schemaVersion: 1,
      version,
      platform: 'linux-x64',
      installedAt: '2026-01-01T00:00:00.000Z',
      path: join(paths.dataDir, 'tui'),
      link: join(paths.dataDir, 'clara-tui'),
    })
  )
}

function saveHostAdapter(version = '1.0.0'): void {
  saveAdapterRecord(
    {
      kind: 'opencode',
      version,
      platform: 'linux-x64',
      path: join(paths.dataDir, 'adapters', 'opencode', version),
      installedAt: '2026-01-01T00:00:00.000Z',
    },
    paths
  )
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-upgrade-plan-'))
  process.env.CLARA_CONFIG_DIR = join(dir, 'config')
  process.env.CLARA_DATA_DIR = join(dir, 'data')
  process.env.CLARA_CACHE_DIR = join(dir, 'cache')
  paths = resolvePaths()
  vi.clearAllMocks()
  mocks.checkForUpdate.mockResolvedValue({
    current: '1.0.0',
    available: true,
    platform: 'linux-x64',
    artifact: { url: `${DEV_URL}/core/clara.tar.gz`, sha256: 'a'.repeat(64), size: 1 },
    manifest: { version: '2.0.0' },
  })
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

describe('upgrade report helpers', () => {
  it('builds public component reports and labels', () => {
    const entries: UpgradeEntry[] = [
      {
        kind: 'core',
        name: 'clara',
        installed: '1.0.0',
        latest: '2.0.0',
        available: true,
        source: 'dev',
        sourceUrl: DEV_URL,
        coreCheck: { current: '1.0.0', available: true } as UpgradeEntry['coreCheck'],
      },
      {
        kind: 'adapter',
        name: 'opencode',
        installed: '1.0.0',
        available: false,
        note: 'container managed',
      },
    ]
    const report = checkReport(entries)
    expect(report.schemaVersion).toBe(1)
    expect(report.allUpToDate).toBe(false)
    expect(report.upgrades).toEqual([
      {
        kind: 'core',
        name: 'clara',
        installed: '1.0.0',
        latest: '2.0.0',
        available: true,
        source: 'dev',
        sourceUrl: DEV_URL,
      },
    ])
    expect(report.components).toHaveLength(2)
    expect(report.components[1]).toEqual({
      kind: 'adapter',
      name: 'opencode',
      installed: '1.0.0',
      available: false,
      note: 'container managed',
    })
    expect(publicCheck(entries[0]!)).not.toHaveProperty('coreCheck')
    expect(componentLabel(entries[0]!)).toBe('clara')
    expect(componentLabel({ kind: 'interface', name: 'desktop' })).toBe('desktop')
    expect(componentLabel({ kind: 'adapter', name: 'opencode' })).toBe('adapter opencode')
  })

  it('tracks errors separately from skipped notes', () => {
    const notes: UpgradeCheck[] = [
      { kind: 'core', name: 'clara', installed: '1.0.0', available: false },
      {
        kind: 'adapter',
        name: 'opencode',
        installed: '1.0.0',
        available: false,
        note: 'container managed',
      },
    ]
    expect(checkReport(notes).allUpToDate).toBe(true)
    expect(checkReport(notes).upgrades).toEqual([])
    expect(
      checkReport([
        ...notes,
        {
          kind: 'interface',
          name: 'tui',
          installed: '1.0.0',
          available: false,
          error: 'unreachable',
        },
      ]).allUpToDate
    ).toBe(false)
  })
})

describe('collectUpgradePlan', () => {
  it('collects core, installed interfaces, and installed adapters', async () => {
    configureDev()
    writeDesktop('1.0.0')
    writeTui('1.0.0')
    saveHostAdapter('1.0.0')
    const { set, resolve } = fakeSet((query) => {
      if (query.section === 'core' && query.product === 'clara') {
        return candidate('core', 'clara', '2.0.0', 'dev', DEV_URL)
      }
      if (query.section === 'interfaces' && query.product === 'desktop') {
        return candidate('interfaces', 'desktop', '1.5.0')
      }
      if (query.section === 'interfaces' && query.product === 'tui') {
        return candidate('interfaces', 'tui', '1.0.0')
      }
      if (query.section === 'adapters' && query.product === 'opencode') {
        return candidate('adapters', 'opencode', '1.2.0')
      }
      throw new Error(`unexpected query ${query.section}/${query.product}`)
    })

    const plan = await collectUpgradePlan({ paths, set })

    expect(
      plan.entries.map((entry) => ({
        kind: entry.kind,
        name: entry.name,
        installed: entry.installed,
        latest: entry.latest,
        available: entry.available,
        source: entry.source,
      }))
    ).toEqual([
      {
        kind: 'core',
        name: 'clara',
        installed: '1.0.0',
        latest: '2.0.0',
        available: true,
        source: 'dev',
      },
      {
        kind: 'interface',
        name: 'desktop',
        installed: '1.0.0',
        latest: '1.5.0',
        available: true,
        source: 'official',
      },
      {
        kind: 'interface',
        name: 'tui',
        installed: '1.0.0',
        latest: '1.0.0',
        available: false,
        source: 'official',
      },
      {
        kind: 'adapter',
        name: 'opencode',
        installed: '1.0.0',
        latest: '1.2.0',
        available: true,
        source: 'official',
      },
    ])
    expect(plan.entries[0]).toMatchObject({ sourceUrl: DEV_URL })
    expect(plan.entries[0]?.coreCheck).toBeDefined()
    expect(plan.entries[1]).toMatchObject({ interfaceKind: 'desktop' })
    expect(plan.entries[1]?.candidate?.version).toBe('1.5.0')
    expect(plan.entries[3]?.candidate?.version).toBe('1.2.0')
    expect(mocks.checkForUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ paths, baseUrl: DEV_URL, publicKey: 'dev-key' })
    )
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'clara', section: 'interfaces', product: 'desktop' }),
      expect.objectContaining({ target: expect.any(String) })
    )
  })

  it('returns component errors without throwing', async () => {
    writeDesktop('1.0.0')
    saveHostAdapter('1.0.0')
    const { set } = fakeSet((query) => {
      if (query.section === 'core') return undefined
      if (query.section === 'interfaces') return undefined
      if (query.section === 'adapters') throw new Error('adapter lookup failed')
      throw new Error(`unexpected query ${query.section}/${query.product}`)
    })

    const plan = await collectUpgradePlan({ paths, set })
    expect(plan.entries).toHaveLength(3)
    expect(plan.entries[0]).toMatchObject({
      kind: 'core',
      available: false,
      error: expect.stringContaining('does not publish core/clara'),
    })
    expect(plan.entries[1]).toMatchObject({
      kind: 'interface',
      name: 'desktop',
      available: false,
      error: expect.stringContaining('no Clara Desktop build'),
    })
    expect(plan.entries[2]).toMatchObject({
      kind: 'adapter',
      name: 'opencode',
      installed: '1.0.0',
      available: false,
      error: 'adapter lookup failed',
    })
    expect(checkReport(plan.entries).allUpToDate).toBe(false)
    expect(mocks.checkForUpdate).not.toHaveBeenCalled()
  })

  it('skips container adapters with a note instead of a lookup', async () => {
    saveAdapterRecord(
      {
        kind: 'opencode',
        version: '1.0.0',
        platform: 'linux-x64',
        container: {
          name: 'clara-adapter-opencode',
          entry: ['node', '/app/dist/index.js'],
          configDir: '/config',
          dataDir: '/data',
        },
        installedAt: '2026-01-01T00:00:00.000Z',
      },
      paths
    )
    mocks.checkForUpdate.mockResolvedValue({
      current: '1.0.0',
      available: false,
      platform: 'linux-x64',
      artifact: { url: `${DEV_URL}/core/clara.tar.gz`, sha256: 'a'.repeat(64), size: 1 },
      manifest: { version: '1.0.0' },
    })
    const { set, resolve } = fakeSet((query) => {
      if (query.section === 'core') return candidate('core', 'clara', '1.0.0')
      throw new Error(`unexpected query ${query.section}/${query.product}`)
    })

    const plan = await collectUpgradePlan({ paths, set })
    expect(plan.entries).toHaveLength(2)
    expect(plan.entries[1]).toMatchObject({
      kind: 'adapter',
      name: 'opencode',
      installed: '1.0.0',
      available: false,
      note: expect.stringContaining('Rebuild and recreate the container'),
    })
    expect(plan.entries[1]?.error).toBeUndefined()
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(checkReport(plan.entries).allUpToDate).toBe(true)
  })

  it('checks an interface independently and reports a missing install as 0.0.0', async () => {
    const { set } = fakeSet((query) => {
      if (query.section === 'interfaces' && query.product === 'desktop') {
        return candidate('interfaces', 'desktop', '0.1.0')
      }
      return undefined
    })
    const entry = await checkInterfaceUpgrade('desktop', { paths, set })
    expect(entry).toMatchObject({
      kind: 'interface',
      name: 'desktop',
      installed: '0.0.0',
      latest: '0.1.0',
      available: true,
      source: 'official',
    })
  })

  it('selects the newest version across candidates even from a lower-priority source', async () => {
    configureDev()
    writeDesktop('1.0.0')
    saveHostAdapter('1.0.0')
    mocks.checkForUpdate.mockResolvedValue({
      current: '1.0.0',
      available: true,
      platform: 'linux-x64',
      artifact: { url: `${DEV_URL}/core/clara.tar.gz`, sha256: 'a'.repeat(64), size: 1 },
      manifest: { version: '2.0.0' },
    })
    const { set, resolve } = fakeSet((query) => {
      if (query.section === 'core' && query.product === 'clara') {
        return [
          candidate('core', 'clara', '1.5.0', 'official', 'https://registry.example.test/v1', 100),
          candidate('core', 'clara', '2.0.0', 'dev', DEV_URL, 10),
        ]
      }
      if (query.section === 'interfaces' && query.product === 'desktop') {
        return [
          candidate(
            'interfaces',
            'desktop',
            '1.5.0',
            'official',
            'https://registry.example.test/v1',
            100
          ),
          candidate('interfaces', 'desktop', '2.0.0', 'dev', DEV_URL, 10),
        ]
      }
      if (query.section === 'adapters' && query.product === 'opencode') {
        return [
          candidate(
            'adapters',
            'opencode',
            '1.2.0',
            'official',
            'https://registry.example.test/v1',
            100
          ),
          candidate('adapters', 'opencode', '1.5.0', 'dev', DEV_URL, 10),
        ]
      }
      throw new Error(`unexpected query ${query.section}/${query.product}`)
    })

    const plan = await collectUpgradePlan({ paths, set })
    expect(
      plan.entries.map((entry) => ({
        kind: entry.kind,
        name: entry.name,
        installed: entry.installed,
        latest: entry.latest,
        available: entry.available,
        downgrade: entry.downgrade,
        source: entry.source,
      }))
    ).toEqual([
      {
        kind: 'core',
        name: 'clara',
        installed: '1.0.0',
        latest: '2.0.0',
        available: true,
        downgrade: undefined,
        source: 'dev',
      },
      {
        kind: 'interface',
        name: 'desktop',
        installed: '1.0.0',
        latest: '2.0.0',
        available: true,
        downgrade: undefined,
        source: 'dev',
      },
      {
        kind: 'adapter',
        name: 'opencode',
        installed: '1.0.0',
        latest: '1.5.0',
        available: true,
        downgrade: undefined,
        source: 'dev',
      },
    ])
    expect(mocks.checkForUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: DEV_URL, publicKey: 'dev-key' })
    )
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'clara', section: 'interfaces', product: 'desktop' }),
      expect.objectContaining({ target: expect.any(String) })
    )
  })

  it('reports lower active candidates as downgrade drift instead of upgrades', async () => {
    writeDesktop('2.0.0')
    saveHostAdapter('2.0.0')
    mocks.checkForUpdate.mockResolvedValue({
      current: '2.0.0',
      available: false,
      platform: 'linux-x64',
      artifact: {
        url: 'https://registry.example.test/clara.tar.gz',
        sha256: 'a'.repeat(64),
        size: 1,
      },
      manifest: { version: '1.5.0' },
    })
    const { set } = fakeSet((query) => {
      if (query.section === 'core' && query.product === 'clara') {
        return candidate('core', 'clara', '1.5.0')
      }
      if (query.section === 'interfaces' && query.product === 'desktop') {
        return candidate('interfaces', 'desktop', '1.5.0')
      }
      if (query.section === 'adapters' && query.product === 'opencode') {
        return candidate('adapters', 'opencode', '1.2.0')
      }
      throw new Error(`unexpected query ${query.section}/${query.product}`)
    })

    const plan = await collectUpgradePlan({ paths, set })
    expect(
      plan.entries.map((entry) => ({
        kind: entry.kind,
        installed: entry.installed,
        latest: entry.latest,
        available: entry.available,
        downgrade: entry.downgrade,
      }))
    ).toEqual([
      { kind: 'core', installed: '2.0.0', latest: '1.5.0', available: false, downgrade: true },
      {
        kind: 'interface',
        installed: '2.0.0',
        latest: '1.5.0',
        available: false,
        downgrade: true,
      },
      { kind: 'adapter', installed: '2.0.0', latest: '1.2.0', available: false, downgrade: true },
    ])
    const report = checkReport(plan.entries)
    expect(report.allUpToDate).toBe(false)
    expect(report.upgrades).toEqual([])
    expect(report.components).toEqual([
      expect.objectContaining({ kind: 'core', downgrade: true }),
      expect.objectContaining({ kind: 'interface', downgrade: true }),
      expect.objectContaining({ kind: 'adapter', downgrade: true }),
    ])
  })

  it('passes an explicit registry selection through resolve queries', async () => {
    configureDev()
    saveHostAdapter('1.0.0')
    mocks.checkForUpdate.mockResolvedValue({
      current: '1.0.0',
      available: false,
      platform: 'linux-x64',
      artifact: { url: `${DEV_URL}/core/clara.tar.gz`, sha256: 'a'.repeat(64), size: 1 },
      manifest: { version: '1.0.0' },
    })
    const { set, resolve } = fakeSet((query) => {
      if (query.section === 'core') return candidate('core', 'clara', '1.0.0', 'dev', DEV_URL)
      if (query.section === 'adapters' && query.product === 'opencode') {
        return candidate('adapters', 'opencode', '1.0.0', 'dev', DEV_URL)
      }
      return undefined
    })
    await collectUpgradePlan({ paths, set, registryId: 'dev' })
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({ registry: 'dev', section: 'core', product: 'clara' })
    )
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({
        registry: 'dev',
        provider: 'clara',
        section: 'adapters',
        product: 'opencode',
      }),
      expect.objectContaining({ target: expect.any(String) })
    )
  })

  it('collects one adapter entry and rejects when the adapter is absent', async () => {
    const { set } = fakeSet((query) => {
      if (query.section === 'adapters' && query.product === 'opencode') {
        return candidate('adapters', 'opencode', '1.2.0')
      }
      return undefined
    })
    await expect(collectAdapterEntry('opencode', { paths, set })).rejects.toThrow(
      'opencode adapter is not installed'
    )
    saveHostAdapter('1.0.0')
    const entry = await collectAdapterEntry('opencode', { paths, set })
    expect(entry).toMatchObject({
      kind: 'adapter',
      name: 'opencode',
      installed: '1.0.0',
      latest: '1.2.0',
      available: true,
      source: 'official',
      sourceUrl: 'https://registry.example.test/v1',
    })
    expect(entry.candidate?.version).toBe('1.2.0')
  })
})
