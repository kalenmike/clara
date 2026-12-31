import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RegistryCandidate, RegistryResolution, RegistrySet } from '@clara/registry'
import {
  checkAdapterUpgrade,
  upgradeAdapter,
  type BinaryRunner,
  type InstallDeps,
} from '../src/adapters/install.ts'
import { readAdapterState, saveAdapterRecord } from '../src/adapters/state.ts'
import { resolvePaths, type ClaraPaths } from '../src/paths.ts'

const roots: string[] = []

function tempPaths(): ClaraPaths {
  const root = mkdtempSync(join(tmpdir(), 'clara-adapter-downgrade-'))
  roots.push(root)
  return resolvePaths({
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
  })
}

function candidate(version: string): RegistryCandidate {
  const sourceUrl = 'https://registry.example.test/v1'
  const artifact = {
    url: `${sourceUrl}/adapters/opencode/${version}/adapter.tar.gz`,
    sha256: 'a'.repeat(64),
    size: 13,
  }
  return {
    source: 'official',
    provider: 'clara',
    section: 'adapters',
    product: 'opencode',
    version,
    priority: 100,
    trusted: true,
    signed: true,
    stale: false,
    fromCache: false,
    sourceUrl,
    package: {
      schemaVersion: 1,
      section: 'adapters',
      provider: 'clara',
      product: 'opencode',
      name: 'OpenCode adapter',
      latest: version,
      versions: {},
    },
    manifest: {
      schemaVersion: 1,
      section: 'adapters',
      provider: 'clara',
      product: 'opencode',
      version,
      artifacts: { 'linux-x64': artifact },
    },
    manifestUrl: `${sourceUrl}/adapters/opencode/${version}.json`,
    artifacts: { 'linux-x64': artifact },
    artifact,
    target: 'linux-x64',
    themes: [],
    plugins: [],
    matchedPlugins: [],
    selected: true,
  }
}

function resolution(value: RegistryCandidate): RegistryResolution {
  return {
    query: { provider: 'clara', section: 'adapters', product: 'opencode' },
    queryText: 'clara/adapters/opencode',
    ambiguous: false,
    coordinates: ['clara/adapters/opencode'],
    candidate: value,
    selected: value,
    candidates: [value],
    shadowed: [],
    ignored: [],
    sources: ['official'],
  }
}

function deps(paths: ClaraPaths, calls: string[][]): InstallDeps {
  const older = candidate('1.0.0')
  const registry = {
    sourceIds: ['official'],
    disabledSourceIds: [],
    resolve: async () => resolution(older),
    fetchArtifact: async () => ({
      bytes: Buffer.from('adapter bytes'),
      url: older.artifact!.url,
      fromCache: false,
      stale: false,
    }),
  } as unknown as RegistrySet
  const runBinary: BinaryRunner = async (_command, args) => {
    calls.push([...args])
    if (args.includes('--help')) {
      return { code: 0, stderr: '', stdout: 'Install options:\n  --reuse-pairing\n' }
    }
    return { code: 0, stderr: '' }
  }
  return {
    registry,
    paths,
    runBinary,
    extract: ({ dest }) => {
      writeFileSync(join(dest, 'clara-adapter-opencode'), '#!/bin/sh\nexit 0\n')
    },
  }
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('adapter downgrade safety', () => {
  it('skips an older active candidate unless allowDowngrade is set', async () => {
    const paths = tempPaths()
    mkdirSync(join(paths.configDir), { recursive: true })
    mkdirSync(join(paths.dataDir), { recursive: true })
    saveAdapterRecord(
      {
        kind: 'opencode',
        version: '2.0.0',
        platform: 'linux-x64',
        path: join(paths.dataDir, 'adapters', 'opencode', '2.0.0'),
        installedAt: '2026-01-01T00:00:00.000Z',
      },
      paths
    )

    const calls: string[][] = []
    const check = await checkAdapterUpgrade('opencode', deps(paths, calls), {
      target: 'linux-x64',
    })
    expect(check).toMatchObject({
      kind: 'opencode',
      installed: '2.0.0',
      latest: '1.0.0',
      available: false,
      downgrade: true,
      source: 'official',
    })

    const skipped = await upgradeAdapter('opencode', deps(paths, calls), {
      target: 'linux-x64',
      start: false,
    })
    expect(skipped).toMatchObject({
      kind: 'opencode',
      from: '2.0.0',
      to: '1.0.0',
      changed: false,
      downgrade: true,
      skipped: true,
    })
    expect(skipped.note).toContain('--allow-downgrade')
    expect(calls).toEqual([])
    expect(readAdapterState(paths).adapters.opencode?.version).toBe('2.0.0')

    const applied = await upgradeAdapter('opencode', deps(paths, calls), {
      target: 'linux-x64',
      start: false,
      allowDowngrade: true,
    })
    expect(applied).toEqual({
      kind: 'opencode',
      from: '2.0.0',
      to: '1.0.0',
      changed: true,
      downgrade: true,
      downgraded: true,
    })
    const record = readAdapterState(paths).adapters.opencode
    expect(record?.version).toBe('1.0.0')
    expect(record?.registryId).toBe('official')
    expect(record?.registryUrl).toBe('https://registry.example.test/v1')
  })

  it('stops and disables the service after an upgrade that must stay stopped', async () => {
    const paths = tempPaths()
    mkdirSync(paths.configDir, { recursive: true })
    saveAdapterRecord(
      {
        kind: 'opencode',
        version: '1.0.0',
        platform: 'linux-x64',
        path: join(paths.dataDir, 'adapters', 'opencode', '1.0.0'),
        installedAt: '2026-01-01T00:00:00.000Z',
      },
      paths
    )
    const calls: string[][] = []
    const disabled: string[] = []
    const report = await upgradeAdapter(
      'opencode',
      {
        ...deps(paths, calls),
        disableLoginService: (kind) => disabled.push(kind),
      },
      { target: 'linux-x64', candidate: candidate('2.0.0'), start: false }
    )
    expect(report).toEqual({ kind: 'opencode', from: '1.0.0', to: '2.0.0', changed: true })
    expect(calls).toEqual([['install', '--help'], ['install', '--reuse-pairing'], ['stop']])
    expect(disabled).toEqual(['opencode'])
  })
})
