import { afterEach, describe, expect, it } from 'vitest'
import type {
  PanelInstallInfo,
  PanelInstallManifest,
  PanelInstallRegistryCandidate,
  PanelInstallRegistryEntry,
  PanelRegistrySource,
} from '@clara/shared-types'
import {
  adapterRepairCommand,
  adapterUpdate,
  fetchInstallInfo,
  installCandidate,
  installCandidates,
  installManifest,
  installOffered,
  installSource,
  latestAdapterVersion,
  registryCheckedAt,
  registryCommand,
  registryError,
  repoCommand,
  supportedPlatforms,
} from './install.ts'
import { configurePanelApi } from './panel-api.ts'

const manifest = (version: string, source: string): PanelInstallManifest => ({
  schemaVersion: 1,
  harness: 'opencode',
  version,
  publishedAt: '2026-11-16T23:00:00.000Z',
  install: `${source}/opencode/manifest.json/install.sh`,
  installSha256: 'a'.repeat(64),
  artifacts: {
    'linux-x64': {
      url: `${source}/opencode.tar.gz`,
      sha256: 'a'.repeat(64),
    },
  },
})

const source = (id: string, priority: number, url: string): PanelRegistrySource => ({
  id,
  url,
  priority,
  trusted: true,
  enabled: true,
  publicKeyConfigured: id === 'official',
  status: 'ok',
  checkedAt: new Date(0).toISOString(),
  signed: id === 'official',
  verified: true,
  counts: {
    sections: 2,
    providers: 1,
    packages: 2,
    versions: 1,
    artifacts: 1,
    themes: 1,
    plugins: 0,
  },
  errors: [],
})

const candidate = (
  registryId: string,
  version: string,
  priority: number,
  selected: boolean
): PanelInstallRegistryCandidate => {
  const url = `https://${registryId}.example/v1`
  return {
    registryId,
    provider: 'clara',
    section: 'adapters',
    product: 'opencode',
    version,
    sourceUrl: url,
    priority,
    trusted: true,
    signed: registryId === 'official',
    stale: false,
    selected,
    manifestUrl: `${url}/opencode/manifest.json`,
    manifest: manifest(version, url),
    installUrl: `${url}/opencode/manifest.json/install.sh`,
  }
}

const opencode: PanelInstallRegistryEntry = {
  kind: 'opencode',
  ok: true,
  checkedAt: new Date(0).toISOString(),
  registryId: 'official',
  provider: 'clara',
  sourceUrl: 'https://official.example/v1',
  priority: 100,
  trusted: true,
  signed: true,
  stale: false,
  manifestUrl: 'https://official.example/v1/opencode/manifest.json',
  manifest: manifest('0.1.0-dev+abc1234', 'https://official.example/v1'),
  candidates: [
    candidate('official', '0.1.0-dev+abc1234', 100, true),
    candidate('dev', '0.2.0', 1000, false),
  ],
  shadowed: [],
  ignored: [],
}

const info: PanelInstallInfo = {
  enabled: true,
  available: true,
  registry: {
    provider: 'clara',
    checkedAt: new Date(0).toISOString(),
    sources: [
      source('official', 100, 'https://official.example/v1'),
      source('dev', 1000, 'https://dev.example/v1'),
    ],
    entries: [
      opencode,
      {
        kind: 'claude',
        ok: false,
        checkedAt: new Date(0).toISOString(),
        candidates: [],
        shadowed: [],
        ignored: [],
        error: 'missing',
      },
    ],
  },
}

describe('install panel helpers', () => {
  afterEach(() => configurePanelApi(null))

  it('reads the registry, asking for a fresh check when the user asks', async () => {
    const paths: string[] = []
    configurePanelApi(async (request) => {
      paths.push(request.path)
      return new Response(JSON.stringify(info), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })

    await fetchInstallInfo()
    await fetchInstallInfo({ refresh: true })
    expect(paths).toEqual(['/panel/api/v1/install', '/panel/api/v1/install?refresh=true'])
  })

  it('reports the most recent registry check time', () => {
    expect(registryCheckedAt(info)).toBe(new Date(0).toISOString())
    expect(registryCheckedAt(undefined)).toBeUndefined()

    const entry = (checkedAt: string): PanelInstallRegistryEntry => ({
      kind: 'opencode',
      ok: true,
      checkedAt,
      candidates: [],
      shadowed: [],
      ignored: [],
    })
    expect(
      registryCheckedAt({
        ...info,
        registry: {
          ...info.registry,
          checkedAt: '',
          entries: [
            entry('2026-11-16T10:00:00.000Z'),
            entry('2026-11-16T12:00:00.000Z'),
            entry('not-a-date'),
          ],
        },
      })
    ).toBe('2026-11-16T12:00:00.000Z')
  })

  it('lists candidates and uses the selected one by default', () => {
    expect(installCandidates(info, 'opencode').map((item) => item.registryId)).toEqual([
      'dev',
      'official',
    ])
    expect(installCandidate(info, 'opencode')?.registryId).toBe('official')
    expect(installCandidate(info, 'opencode', 'dev')?.version).toBe('0.2.0')
    expect(installManifest(info, 'opencode')?.version).toBe('0.1.0-dev+abc1234')
    expect(installManifest(info, 'opencode', 'dev')?.version).toBe('0.2.0')
    expect(supportedPlatforms(installManifest(info, 'opencode'))).toEqual(['linux-x64'])
    expect(installManifest(info, 'claude')).toBeUndefined()
    expect(installManifest(info, 'opencode', 'missing')).toBeUndefined()
    expect(registryError(info, 'claude')).toBe('missing')
  })

  it('reports where the chosen release comes from', () => {
    expect(installSource(info, 'opencode')).toEqual({
      registryId: 'official',
      provider: 'clara',
      sourceUrl: 'https://official.example/v1',
    })
    expect(installSource(info, 'opencode', 'dev')).toEqual({
      registryId: 'dev',
      provider: 'clara',
      sourceUrl: 'https://dev.example/v1',
    })
    expect(installSource(info, 'claude')).toEqual({})
  })

  it('builds the registry command for the selected source', () => {
    expect(registryCommand(info, 'opencode', 'code')).toBe(
      "curl -fsSL https://official.example/v1/opencode/manifest.json/install.sh | CLARA_ADAPTER_REGISTRY_URL='https://official.example/v1' sh -s -- --pair code"
    )
    expect(registryCommand(info, 'opencode', 'code', 'dev')).toBe(
      "curl -fsSL https://dev.example/v1/opencode/manifest.json/install.sh | CLARA_ADAPTER_REGISTRY_URL='https://dev.example/v1' sh -s -- --pair code"
    )
    expect(registryCommand(info, 'claude', 'code')).toBeUndefined()
    expect(registryCommand(info, 'opencode', 'code', 'missing')).toBeUndefined()
  })

  it('builds a repair command that reuses the saved pairing', () => {
    expect(adapterRepairCommand(info, 'opencode')).toBe(
      "curl -fsSL https://official.example/v1/opencode/manifest.json/install.sh | CLARA_ADAPTER_REGISTRY_URL='https://official.example/v1' sh -s -- --reuse-pairing"
    )
    expect(latestAdapterVersion(info, 'opencode')).toBe('0.1.0-dev+abc1234')
    expect(latestAdapterVersion(info, 'opencode', 'dev')).toBe('0.2.0')
  })

  it('uses the release timestamp for a development adapter', () => {
    expect(
      adapterUpdate(info, {
        kind: 'opencode',
        adapterVersion: '0.1.0-dev+7572258',
        adapterInstalledAt: '2026-11-16T16:00:00.000Z',
      })
    ).toEqual({ latest: '0.1.0-dev+abc1234', available: true })
    expect(
      adapterUpdate(
        info,
        {
          kind: 'opencode',
          adapterVersion: '0.2.0',
          adapterInstalledAt: '2026-11-16T16:00:00.000Z',
        },
        'dev'
      )
    ).toEqual({ latest: '0.2.0', available: false })
    expect(adapterUpdate(info, { kind: 'claude', adapterVersion: '0.1.0' })).toEqual({
      latest: undefined,
      available: false,
    })
  })

  it('keeps the repository command as a fallback', () => {
    expect(repoCommand('claude', 'code')).toBe('clara adapter install claude --pair code')
  })

  it('offers setup only when the hub can share a command', () => {
    expect(installOffered(info)).toBe(true)
    expect(installOffered(undefined)).toBe(false)
    expect(installOffered({ ...info, enabled: false })).toBe(false)
    expect(
      installOffered({
        ...info,
        available: false,
        reason: 'Adapter setup is off.',
      })
    ).toBe(false)
  })
})
