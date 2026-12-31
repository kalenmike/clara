import { afterEach, describe, expect, it } from 'vitest'
import type {
  AdapterInstallJob,
  AdapterInstallJobInput,
  AdapterInstallOffer,
  AdapterInstallOfferInput,
  PanelInstallInfo,
  PanelInstallManifest,
  PanelInstallRegistryCandidate,
  PanelInstallRegistryEntry,
  PanelInstallTargets,
  PanelRegistrySource,
} from '@clara/shared-types'
import {
  adapterRepairCommand,
  adapterUpdate,
  cancelInstallJob,
  createAdapterOffer,
  fetchInstallInfo,
  fetchInstallJob,
  fetchInstallTargets,
  installCandidate,
  installCandidates,
  installManifest,
  installSource,
  latestAdapterVersion,
  registryCheckedAt,
  registryCommand,
  registryError,
  repoCommand,
  startInstallJob,
  supportedPlatforms,
} from './install.ts'
import { configurePanelHubClient } from './hub-api.ts'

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
  afterEach(() => {
    configurePanelHubClient(null)
  })

  it('reads the registry, asking for a fresh check when the user asks', async () => {
    const paths: string[] = []
    configurePanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: async (input, init) => {
        const request = new Request(input, init)
        const url = new URL(request.url)
        paths.push(`${url.pathname}${url.search}`)
        return new Response(JSON.stringify(info), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      },
    })

    await fetchInstallInfo()
    await fetchInstallInfo({ refresh: true })
    expect(paths).toEqual(['/v1/install', '/v1/install?refresh=true'])
  })

  it('creates an adapter offer through the hub pairing route', async () => {
    const offer: AdapterInstallOffer = {
      pairing: {
        id: 'pairing-1',
        kind: 'opencode',
        label: 'OpenCode',
        code: 'pair-code',
        transport: 'relay',
        installMethod: 'docker',
        wsUrl: 'ws://127.0.0.1:8788/ws',
        room: 'room',
        fingerprint: 'fingerprint',
        expiresAt: '2026-12-06T10:00:00.000Z',
        createdAt: '2026-12-06T09:00:00.000Z',
      },
      manifest: manifest('0.1.0', 'https://official.example/v1'),
      command: 'curl -fsSL https://official.example/v1/opencode/manifest.json/install.sh | sh',
      deepLink: 'clara://install?code=pair-code',
      registryId: 'official',
      provider: 'clara',
      sourceUrl: 'https://official.example/v1',
    }
    const requests: Array<{ method: string; url: string; body?: string }> = []
    configurePanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: async (input, init) => {
        const request = new Request(input, init)
        requests.push({
          method: request.method,
          url: request.url,
          ...(typeof init?.body === 'string' ? { body: init.body } : {}),
        })
        return new Response(JSON.stringify(offer), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      },
    })
    const input: AdapterInstallOfferInput = {
      kind: 'opencode',
      method: 'docker',
      transport: 'relay',
      wsUrl: 'ws://127.0.0.1:8788/ws',
      opencodeUrl: 'http://127.0.0.1:4096',
      harnessPath: '/usr/local/bin/opencode',
      registryId: 'official',
      forward: { alias: 'build', remotePort: 8788 },
    }

    await expect(createAdapterOffer(input)).resolves.toEqual(offer)
    expect(requests).toHaveLength(1)
    expect(requests[0]?.method).toBe('POST')
    expect(requests[0]?.url).toBe('http://panel.test/v1/harness/pairings')
    expect(JSON.parse(requests[0]?.body ?? '')).toEqual(input)
  })

  it('reads install targets and manages install jobs through the hub', async () => {
    const requests: Array<{ method: string; path: string; body?: string }> = []
    const targets: PanelInstallTargets = {
      ssh: { available: true, hosts: [{ alias: 'build', hostname: 'build.example' }] },
      docker: { available: false, reason: 'Docker is not running.', containers: [] },
    }
    const job: AdapterInstallJob = {
      id: 'job-1',
      kind: 'opencode',
      method: 'local',
      target: 'hub machine',
      state: 'running',
      startedAt: new Date(0).toISOString(),
      lines: [],
    }
    const json = (value: unknown, status = 200): Response =>
      new Response(JSON.stringify(value), {
        status,
        headers: { 'content-type': 'application/json' },
      })
    configurePanelHubClient({
      baseUrl: 'http://panel.test',
      fetch: async (input, init) => {
        const request = new Request(input, init)
        const url = new URL(request.url)
        const path = url.pathname
        requests.push({
          method: request.method,
          path,
          ...(typeof init?.body === 'string' ? { body: init.body } : {}),
        })
        if (request.method === 'GET' && path === '/v1/install/targets') {
          return json(targets)
        }
        if (request.method === 'POST' && path === '/v1/install/jobs') {
          return json(job, 201)
        }
        if (request.method === 'GET' && path === '/v1/install/jobs/job-1') {
          return json({ ...job, state: 'succeeded' })
        }
        if (request.method === 'DELETE' && path === '/v1/install/jobs/job-1') {
          return json({ ok: true })
        }
        return new Response(null, { status: 404 })
      },
    })

    await expect(fetchInstallTargets()).resolves.toEqual(targets)
    const input: AdapterInstallJobInput = {
      kind: 'opencode',
      method: 'local',
      pairingCode: 'code',
      registryId: 'official',
    }
    await expect(startInstallJob(input)).resolves.toEqual(job)
    await expect(fetchInstallJob('job-1')).resolves.toMatchObject({ state: 'succeeded' })
    await expect(cancelInstallJob('job-1')).resolves.toBeUndefined()
    expect(requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      'GET /v1/install/targets',
      'POST /v1/install/jobs',
      'GET /v1/install/jobs/job-1',
      'DELETE /v1/install/jobs/job-1',
    ])
    expect(JSON.parse(requests[1]?.body ?? '')).toEqual(input)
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
    const officialOnly: PanelInstallInfo = {
      ...info,
      registry: {
        ...info.registry,
        entries: [
          {
            ...opencode,
            candidates: [candidate('official', '0.1.0-dev+abc1234', 100, true)],
          },
        ],
      },
    }
    expect(
      adapterUpdate(officialOnly, {
        kind: 'opencode',
        adapterVersion: '0.1.0-dev+7572258',
        adapterInstalledAt: '2026-11-16T16:00:00.000Z',
      })
    ).toEqual({ latest: '0.1.0-dev+abc1234', available: true })
    expect(
      adapterUpdate(info, {
        kind: 'opencode',
        adapterVersion: '0.2.0',
        adapterInstalledAt: '2026-11-16T16:00:00.000Z',
      })
    ).toEqual({ latest: '0.2.0', available: false })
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

  it('offers an update from a newer lower-priority source without downgrades', () => {
    const entry: PanelInstallRegistryEntry = {
      ...opencode,
      registryId: 'official',
      manifest: manifest('0.1.0', 'https://official.example/v1'),
      candidates: [
        candidate('official', '0.1.0', 1_000, true),
        candidate('dev', '0.3.0', 100, false),
      ],
    }
    const updated: PanelInstallInfo = {
      ...info,
      registry: { ...info.registry, entries: [entry] },
    }

    expect(installCandidate(updated, 'opencode')?.registryId).toBe('official')
    expect(
      adapterUpdate(updated, {
        kind: 'opencode',
        adapterVersion: '0.2.0',
        adapterInstalledAt: '2026-11-16T16:00:00.000Z',
      })
    ).toEqual({ latest: '0.3.0', available: true })
    expect(
      adapterUpdate(updated, {
        kind: 'opencode',
        adapterVersion: '0.4.0',
        adapterInstalledAt: '2026-11-16T16:00:00.000Z',
      })
    ).toEqual({ latest: '0.3.0', available: false })
  })

  it('keeps the repository command as a fallback', () => {
    expect(repoCommand('claude', 'code')).toBe('clara adapters install claude --pair code')
  })
})
