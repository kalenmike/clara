import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { afterEach, describe, expect, it } from 'vitest'
import {
  adapterBinaryName,
  readAdapterProvenance,
  writeAdapterProvenance,
} from '@clara/adapter-artifact'
import { defaultRegistryConfig, writeRegistryConfig } from '@clara/registry'
import {
  adapterUpdateStatusPath,
  applyAdapterUpdate,
  checkAdapterUpdate,
  readAdapterUpdateStatus,
  registerAdapterUpdateRoutes,
  stageAdapterUpdate,
} from '../src/index.ts'
import { pruneAdapterInstallVersions } from '../src/versions.ts'

const roots: string[] = []

function tempDir(): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-adapter-update-'))
  roots.push(root)
  return root
}

function paths(root: string) {
  return {
    name: 'opencode',
    configDir: join(root, 'config'),
    dataDir: join(root, 'data'),
    configPath: join(root, 'config', 'config.json'),
    identityPath: join(root, 'data', 'identity.json'),
    logPath: join(root, 'data', 'adapter.log'),
    pidPath: join(root, 'data', 'adapter.pid'),
    statePath: join(root, 'data', 'state.json'),
  }
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

type RegistryFixture = {
  fetch: typeof fetch
  version: string
}

/**
 * A minimal unsigned v1 registry with one OpenCode adapter package and one
 * artifact. References use absolute URLs so the fixture does not care which
 * parent document resolves them.
 */
function registryFixture(options: {
  base: string
  artifactBase?: string
  version: string
  publishedAt?: string
  archive?: Buffer
  target?: string
  provider?: string
}): RegistryFixture {
  const base = options.base.replace(/\/+$/, '')
  const artifactBase = (options.artifactBase ?? base).replace(/\/+$/, '')
  const target = options.target ?? 'linux-x64'
  const provider = options.provider ?? 'clara'
  const archive = options.archive ?? Buffer.from('adapter archive')
  const files = new Map<string, Buffer>()
  const write = (path: string, value: unknown) => {
    const bytes = Buffer.from(JSON.stringify(value))
    files.set(`${base}/${path}`, bytes)
    return { url: `${base}/${path}`, sha256: sha256(bytes) }
  }

  files.set(`${artifactBase}/adapter.tar.gz`, archive)
  const artifact = {
    url: `${artifactBase}/adapter.tar.gz`,
    sha256: sha256(archive),
    size: archive.length,
  }

  const versionRef = write(`providers/${provider}/adapters/opencode/${options.version}.json`, {
    schemaVersion: 1,
    section: 'adapters',
    provider,
    product: 'opencode',
    version: options.version,
    ...(options.publishedAt ? { publishedAt: options.publishedAt } : {}),
    artifacts: { [target]: artifact },
  })
  const packageRef = write(`providers/${provider}/adapters/opencode/index.json`, {
    schemaVersion: 1,
    section: 'adapters',
    provider,
    product: 'opencode',
    name: 'OpenCode adapter',
    latest: options.version,
    versions: { [options.version]: versionRef },
  })
  const providerListRef = write(`providers/${provider}/adapters/index.json`, {
    schemaVersion: 1,
    section: 'adapters',
    provider,
    packages: { opencode: packageRef },
  })
  const providerRef = write(`providers/${provider}/index.json`, {
    schemaVersion: 1,
    provider: { id: provider, name: provider === 'clara' ? 'Clara' : provider },
    sections: { adapters: providerListRef },
  })
  const adaptersRef = write('adapters/index.json', {
    schemaVersion: 1,
    section: 'adapters',
    providers: { [provider]: providerRef },
  })
  const coreRef = write('core/index.json', {
    schemaVersion: 1,
    section: 'core',
    packages: {},
  })
  write('index.json', {
    schemaVersion: 1,
    sections: { core: coreRef, adapters: adaptersRef },
  })

  return {
    version: options.version,
    fetch: (async (input: string | URL | Request) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const bytes = files.get(url)
      if (!bytes) return new Response('missing', { status: 404 })
      return new Response(bytes, { status: 200 })
    }) as typeof fetch,
  }
}

function provenance(
  root: string,
  input: {
    version: string
    registryUrl: string
    registryId?: string
    installedAt: string
  }
): void {
  writeAdapterProvenance(root, {
    schemaVersion: 1,
    kind: 'opencode',
    version: input.version,
    platform: 'linux-x64',
    source: 'registry',
    registryUrl: input.registryUrl,
    ...(input.registryId ? { registryId: input.registryId } : {}),
    provider: 'clara',
    section: 'adapters',
    installedAt: input.installedAt,
  })
}

function adapterArchive(): Buffer {
  const artifactDir = tempDir()
  writeFileSync(join(artifactDir, 'clara-adapter-opencode'), '#!/bin/sh\nexit 0\n', {
    mode: 0o755,
  })
  const archive = join(tempDir(), 'adapter.tar.gz')
  const tar = spawnSync('tar', ['-czf', archive, '-C', artifactDir, '.'])
  expect(tar.status).toBe(0)
  return readFileSync(archive)
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('adapter update status', () => {
  it('reads idle when no update has run', () => {
    const status = readAdapterUpdateStatus(paths(tempDir()))
    expect(status.state).toBe('idle')
  })

  it('reads the recorded status and ignores a malformed record', () => {
    const adapterPaths = paths(tempDir())
    mkdirSync(adapterPaths.dataDir, { recursive: true })
    writeFileSync(
      adapterUpdateStatusPath(adapterPaths),
      JSON.stringify({
        schemaVersion: 1,
        state: 'rolled-back',
        from: '0.1.0',
        to: '0.2.0',
        startedAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString(),
        error: 'did not authenticate',
        rolledBack: true,
      })
    )
    expect(readAdapterUpdateStatus(adapterPaths)).toMatchObject({
      state: 'rolled-back',
      from: '0.1.0',
      to: '0.2.0',
      rolledBack: true,
    })

    writeFileSync(adapterUpdateStatusPath(adapterPaths), '{"schemaVersion":2}')
    expect(readAdapterUpdateStatus(adapterPaths).state).toBe('idle')
  })
})

describe('adapter update checks', () => {
  it('uses the version manifest timestamp for a development build', async () => {
    const base = tempDir()
    const root = join(base, 'opencode', '0.1.0-dev+7572258')
    mkdirSync(root, { recursive: true })
    const registryBase = 'https://registry.test/v1'
    provenance(root, {
      version: '0.1.0-dev+7572258',
      registryUrl: registryBase,
      registryId: 'dev',
      installedAt: '2026-11-16T16:00:00.000Z',
    })
    const registry = registryFixture({
      base: registryBase,
      version: '0.1.0-dev+8809f65',
      publishedAt: '2026-11-16T23:00:00.000Z',
    })

    const result = await checkAdapterUpdate({
      kind: 'opencode',
      label: 'OpenCode',
      version: '0.1.0-dev+7572258',
      paths: paths(base),
      containerized: false,
      root,
      platform: 'linux-x64',
      fetchImpl: registry.fetch,
    })
    expect(result.available).toBe(true)
    expect(result.registryId).toBe('dev')

    provenance(root, {
      version: '0.1.0-dev+8809f65',
      registryUrl: registryBase,
      registryId: 'dev',
      installedAt: '2026-11-16T23:30:00.000Z',
    })
    const current = await checkAdapterUpdate({
      kind: 'opencode',
      label: 'OpenCode',
      version: '0.1.0-dev+8809f65',
      paths: paths(base),
      containerized: false,
      root,
      platform: 'linux-x64',
      fetchImpl: registry.fetch,
    })
    expect(current.available).toBe(false)
  })

  it('repairs a legacy product-path recorded registry', async () => {
    const base = tempDir()
    const root = join(base, 'opencode', '0.1.0')
    mkdirSync(root, { recursive: true })
    const registryBase = 'https://registry.test/v1'
    provenance(root, {
      version: '0.1.0',
      registryUrl: `${registryBase}/providers/clara/adapters/opencode`,
      installedAt: '2026-11-16T16:00:00.000Z',
    })
    const registry = registryFixture({
      base: registryBase,
      version: '0.1.1',
      publishedAt: '2026-11-16T23:00:00.000Z',
    })

    const result = await checkAdapterUpdate({
      kind: 'opencode',
      label: 'OpenCode',
      version: '0.1.0',
      paths: paths(base),
      containerized: false,
      root,
      platform: 'linux-x64',
      fetchImpl: registry.fetch,
    })
    expect(result.available).toBe(true)
    expect(result.registryUrl).toBe(registryBase)
  })

  it('reports a missing recorded source clearly', async () => {
    const base = tempDir()
    const root = join(base, 'opencode', '0.1.0')
    mkdirSync(root, { recursive: true })
    provenance(root, {
      version: '0.1.0',
      registryUrl: 'https://missing.test/v1',
      registryId: 'dev',
      installedAt: new Date().toISOString(),
    })

    await expect(
      checkAdapterUpdate({
        kind: 'opencode',
        label: 'OpenCode',
        version: '0.1.0',
        paths: paths(base),
        containerized: false,
        root,
        platform: 'linux-x64',
        fetchImpl: (async () => new Response('missing', { status: 404 })) as typeof fetch,
      })
    ).rejects.toMatchObject({
      code: 'registry_invalid',
      message: expect.stringContaining('recorded registry'),
    })
  })
})

describe('adapter update staging', () => {
  it('downloads, verifies, and extracts from the recorded unsigned source', async () => {
    const base = tempDir()
    const root = join(base, 'opencode', '0.1.0')
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'clara-adapter-opencode'), 'old')
    provenance(root, {
      version: '0.1.0',
      registryUrl: 'http://127.0.0.1:1/v1',
      registryId: 'dev',
      installedAt: new Date().toISOString(),
    })

    const bytes = adapterArchive()

    const registryBase = 'http://127.0.0.1:8799/v1'
    const registry = registryFixture({ base: registryBase, version: '0.2.0', archive: bytes })
    const adapterPaths = paths(base)
    adapterPaths.dataDir = join(base, 'data')
    let planPath: string | undefined
    const provenanceBefore = readAdapterProvenance(root)
    expect(provenanceBefore).toBeDefined()
    writeAdapterProvenance(root, { ...provenanceBefore!, registryUrl: registryBase })

    const result = await stageAdapterUpdate(
      {
        kind: 'opencode',
        label: 'OpenCode',
        version: '0.1.0',
        paths: adapterPaths,
        containerized: false,
        root,
        platform: 'linux-x64',
        fetchImpl: registry.fetch,
        supervise: (_paths, plan) => {
          planPath = plan
        },
      },
      '0.2.0'
    )
    expect(result).toEqual({ from: '0.1.0', to: '0.2.0' })
    expect(existsSync(join(base, 'opencode', '0.2.0', 'clara-adapter-opencode'))).toBe(true)
    expect(readAdapterUpdateStatus(adapterPaths).state).toBe('restarting')
    expect(planPath).toBeDefined()
    expect(JSON.parse(readFileSync(planPath!, 'utf8'))).toMatchObject({
      from: '0.1.0',
      to: '0.2.0',
      newRoot: join(base, 'opencode', '0.2.0'),
      registryUrl: registryBase,
      registryId: 'dev',
      provider: 'clara',
      section: 'adapters',
    })
  })

  it('allows a private-network HTTP artifact URL', async () => {
    const base = tempDir()
    const root = join(base, 'opencode', '0.1.0')
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'clara-adapter-opencode'), 'old')
    const registryBase = 'http://192.168.1.40:8799/v1'
    provenance(root, {
      version: '0.1.0',
      registryUrl: registryBase,
      registryId: 'dev',
      installedAt: new Date().toISOString(),
    })
    const registry = registryFixture({
      base: registryBase,
      version: '0.2.0',
      archive: adapterArchive(),
    })

    const result = await stageAdapterUpdate(
      {
        kind: 'opencode',
        label: 'OpenCode',
        version: '0.1.0',
        paths: paths(base),
        containerized: false,
        root,
        platform: 'linux-x64',
        fetchImpl: registry.fetch,
        supervise: () => {},
      },
      '0.2.0'
    )
    expect(result).toEqual({ from: '0.1.0', to: '0.2.0' })
    expect(existsSync(join(base, 'opencode', '0.2.0', 'clara-adapter-opencode'))).toBe(true)
  })

  it('leaves old version directories in place while staging an update', async () => {
    const base = tempDir()
    const configDir = join(base, 'config')
    writeRegistryConfig(
      { ...defaultRegistryConfig(), install: { keepVersions: 1 } },
      { path: join(configDir, 'config.json') }
    )
    const previousConfigDir = process.env.CLARA_CONFIG_DIR
    process.env.CLARA_CONFIG_DIR = configDir
    try {
      const registryBase = 'http://127.0.0.1:8799/v1'
      const root = join(base, 'opencode', '0.2.0')
      const older = join(base, 'opencode', '0.1.0')
      mkdirSync(root, { recursive: true })
      mkdirSync(older, { recursive: true })
      writeFileSync(join(root, 'clara-adapter-opencode'), 'old')
      provenance(root, {
        version: '0.2.0',
        registryUrl: registryBase,
        registryId: 'dev',
        installedAt: new Date().toISOString(),
      })
      const registry = registryFixture({
        base: registryBase,
        version: '0.3.0',
        archive: adapterArchive(),
      })

      const result = await stageAdapterUpdate(
        {
          kind: 'opencode',
          label: 'OpenCode',
          version: '0.2.0',
          paths: paths(base),
          containerized: false,
          root,
          platform: 'linux-x64',
          fetchImpl: registry.fetch,
          supervise: () => {},
        },
        '0.3.0'
      )
      expect(result).toEqual({ from: '0.2.0', to: '0.3.0' })
      expect(existsSync(root)).toBe(true)
      expect(existsSync(older)).toBe(true)
      expect(existsSync(join(base, 'opencode', '0.3.0'))).toBe(true)
    } finally {
      if (previousConfigDir === undefined) delete process.env.CLARA_CONFIG_DIR
      else process.env.CLARA_CONFIG_DIR = previousConfigDir
    }
  })

  it('rejects a public HTTP artifact URL', async () => {
    const base = tempDir()
    const root = join(base, 'opencode', '0.1.0')
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'clara-adapter-opencode'), 'old')
    provenance(root, {
      version: '0.1.0',
      registryUrl: 'https://registry.test/v1',
      registryId: 'dev',
      installedAt: new Date().toISOString(),
    })
    const registry = registryFixture({
      base: 'https://registry.test/v1',
      artifactBase: 'http://registry.example',
      version: '0.2.0',
      archive: adapterArchive(),
    })

    await expect(
      stageAdapterUpdate(
        {
          kind: 'opencode',
          label: 'OpenCode',
          version: '0.1.0',
          paths: paths(base),
          containerized: false,
          root,
          platform: 'linux-x64',
          fetchImpl: registry.fetch,
          supervise: () => {},
        },
        '0.2.0'
      )
    ).rejects.toMatchObject({
      code: 'registry_invalid',
      message: expect.stringContaining('private network'),
    })
    expect(existsSync(join(base, 'opencode', '0.2.0', 'clara-adapter-opencode'))).toBe(false)
  })
})

describe('adapter update HTTP request', () => {
  it('stages from an override source and records it in the plan', async () => {
    const base = tempDir()
    const root = join(base, 'opencode', '0.1.0')
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'clara-adapter-opencode'), 'old')
    provenance(root, {
      version: '0.1.0',
      registryUrl: 'http://127.0.0.1:1/v1',
      registryId: 'dev',
      installedAt: new Date().toISOString(),
    })
    const overrideBase = 'http://127.0.0.1:8799/v1'
    const registry = registryFixture({
      base: overrideBase,
      version: '0.2.0',
      archive: adapterArchive(),
      provider: 'custom',
    })
    const adapterPaths = paths(base)
    let planPath: string | undefined
    const app = new Hono()
    registerAdapterUpdateRoutes(app, {
      kind: 'opencode',
      label: 'OpenCode',
      version: '0.1.0',
      paths: adapterPaths,
      containerized: false,
      root,
      platform: 'linux-x64',
      fetchImpl: registry.fetch,
      supervise: (_paths, plan) => {
        planPath = plan
      },
    })

    const response = await app.request('/harness/v1/maintenance/update', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        version: '0.2.0',
        source: {
          registryId: 'other',
          registryUrl: `${overrideBase}/`,
          provider: 'custom',
        },
      }),
    })

    expect(response.status).toBe(202)
    expect(await response.json()).toMatchObject({
      accepted: true,
      from: '0.1.0',
      to: '0.2.0',
    })
    expect(existsSync(join(base, 'opencode', '0.2.0', 'clara-adapter-opencode'))).toBe(true)
    expect(planPath).toBeDefined()
    expect(JSON.parse(readFileSync(planPath!, 'utf8'))).toMatchObject({
      from: '0.1.0',
      to: '0.2.0',
      registryUrl: overrideBase,
      registryId: 'other',
      provider: 'custom',
      section: 'adapters',
    })
  })

  it('rejects a malformed source override with invalid_request', async () => {
    const base = tempDir()
    const root = join(base, 'opencode', '0.1.0')
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'clara-adapter-opencode'), 'old')
    provenance(root, {
      version: '0.1.0',
      registryUrl: 'http://127.0.0.1:1/v1',
      registryId: 'dev',
      installedAt: new Date().toISOString(),
    })
    const adapterPaths = paths(base)
    const app = new Hono()
    registerAdapterUpdateRoutes(app, {
      kind: 'opencode',
      label: 'OpenCode',
      version: '0.1.0',
      paths: adapterPaths,
      containerized: false,
      root,
      platform: 'linux-x64',
      fetchImpl: (async () => new Response('missing', { status: 404 })) as typeof fetch,
      supervise: () => {},
    })

    const invalidBodies: unknown[] = [
      { version: '0.2.0', source: 'dev' },
      { source: { registryUrl: 'http://127.0.0.1:8799/v1' } },
      { source: { registryId: 'Bad ID', registryUrl: 'http://127.0.0.1:8799/v1' } },
      { source: { registryId: 'dev', registryUrl: 42 } },
      { source: { registryId: 'dev', registryUrl: 'http://registry.example/v1' } },
      { source: { registryId: 'dev', registryUrl: 'http://127.0.0.1:8799/v1', provider: 1 } },
      { source: { registryId: 'dev', registryUrl: 'http://127.0.0.1:8799/v1', section: 'core' } },
      { version: 2 },
    ]
    for (const body of invalidBodies) {
      const response = await app.request('/harness/v1/maintenance/update', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      expect(response.status, JSON.stringify(body)).toBe(400)
      expect(await response.json(), JSON.stringify(body)).toMatchObject({
        error: { code: 'invalid_request' },
      })
    }
    expect(readAdapterUpdateStatus(adapterPaths).state).toBe('idle')
    expect(existsSync(join(base, 'opencode', '0.2.0'))).toBe(false)
  })
})

describe('adapter install version retention', () => {
  it('prunes old versions using the configured limit and keeps non-version entries', () => {
    const base = tempDir()
    const configDir = join(base, 'config')
    writeRegistryConfig(
      { ...defaultRegistryConfig(), install: { keepVersions: 2 } },
      { path: join(configDir, 'config.json') }
    )
    const versions = join(base, 'opencode')
    for (const entry of ['0.1.0', '0.2.0', '0.3.0', '0.4.0', 'prompts', 'modes', 'telemetry']) {
      mkdirSync(join(versions, entry), { recursive: true })
    }
    writeFileSync(join(versions, 'state.json'), '{}')

    const removed = pruneAdapterInstallVersions(versions, '0.4.0', configDir)

    expect(removed.sort()).toEqual(['0.1.0', '0.2.0'])
    for (const kept of ['0.3.0', '0.4.0', 'prompts', 'modes', 'telemetry', 'state.json']) {
      expect(existsSync(join(versions, kept)), kept).toBe(true)
    }
    expect(existsSync(join(versions, '0.1.0'))).toBe(false)
    expect(existsSync(join(versions, '0.2.0'))).toBe(false)
  })

  it('falls back to keeping three versions without a Clara config', () => {
    const base = tempDir()
    const versions = join(base, 'opencode')
    for (const entry of ['0.1.0', '0.2.0', '0.3.0', '0.4.0']) {
      mkdirSync(join(versions, entry), { recursive: true })
    }

    const removed = pruneAdapterInstallVersions(versions, '0.4.0', join(base, 'missing-config'))

    expect(removed).toEqual(['0.1.0'])
    for (const kept of ['0.2.0', '0.3.0', '0.4.0']) {
      expect(existsSync(join(versions, kept)), kept).toBe(true)
    }
    expect(existsSync(join(versions, '0.1.0'))).toBe(false)
  })

  it('prunes old versions after a successful apply-update', async () => {
    const base = tempDir()
    const configDir = join(base, 'config')
    writeRegistryConfig(
      { ...defaultRegistryConfig(), install: { keepVersions: 1 } },
      { path: join(configDir, 'config.json') }
    )
    const previousEnv = { ...process.env }
    const isolatedHome = join(base, 'home')
    mkdirSync(isolatedHome, { recursive: true })
    process.env.CLARA_CONFIG_DIR = configDir
    process.env.HOME = isolatedHome
    process.env.XDG_CONFIG_HOME = join(isolatedHome, '.config')
    delete process.env.XDG_RUNTIME_DIR
    try {
      const adapterPaths = paths(base)
      const versions = join(base, 'opencode')
      const oldRoot = join(versions, '0.2.0')
      const older = join(versions, '0.1.0')
      const newRoot = join(versions, '0.3.0')
      for (const directory of [oldRoot, older, newRoot, join(versions, 'prompts')]) {
        mkdirSync(directory, { recursive: true })
      }
      writeFileSync(join(oldRoot, 'clara-adapter-opencode'), 'old')
      writeFileSync(
        join(newRoot, adapterBinaryName('opencode', 'linux-x64')),
        '#!/bin/sh\nexit 0\n',
        {
          mode: 0o755,
        }
      )
      const exited = spawnSync(process.execPath, ['-e', ''])
      const planPath = join(adapterPaths.dataDir, 'update-plan.json')
      mkdirSync(adapterPaths.dataDir, { recursive: true })
      writeFileSync(
        planPath,
        JSON.stringify({
          schemaVersion: 1,
          kind: 'opencode',
          label: 'OpenCode',
          from: '0.2.0',
          to: '0.3.0',
          platform: 'linux-x64',
          oldRoot,
          newRoot,
          registryUrl: 'http://127.0.0.1:8799/v1',
          registryId: 'dev',
          provider: 'clara',
          section: 'adapters',
          installArgs: [],
          pid: exited.pid,
          startedAt: new Date().toISOString(),
        })
      )
      writeFileSync(
        adapterPaths.statePath,
        JSON.stringify({
          pid: process.pid,
          startedAt: Date.now(),
          updatedAt: Date.now(),
          harnessId: 'harness',
          hub: {
            url: 'ws://127.0.0.1:1',
            status: 'authenticated',
            connected: true,
            authenticated: true,
          },
          harness: { url: 'http://127.0.0.1:1', reachable: true },
        })
      )

      await applyAdapterUpdate({ kind: 'opencode', label: 'OpenCode', paths: adapterPaths }, [
        '--plan',
        planPath,
      ])

      expect(readAdapterUpdateStatus(adapterPaths).state).toBe('succeeded')
      expect(existsSync(planPath)).toBe(false)
      expect(existsSync(newRoot)).toBe(true)
      expect(existsSync(oldRoot)).toBe(false)
      expect(existsSync(older)).toBe(false)
      expect(existsSync(join(versions, 'prompts'))).toBe(true)
    } finally {
      for (const key of Object.keys(process.env)) {
        if (!(key in previousEnv)) delete process.env[key]
      }
      Object.assign(process.env, previousEnv)
    }
  })
})
