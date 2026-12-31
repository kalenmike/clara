import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defaultRegistryConfig, writeRegistryConfig } from '@clara/registry'
import type { ReleaseArtifact } from '@clara/release'
import {
  installTui,
  readTuiInstallInfo,
  tuiPlatformKey,
  tuiStatus,
  TuiUnavailableError,
  uninstallTui,
} from '../src/release/tui.ts'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'clara-tui-'))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function artifact(bytes: Buffer): ReleaseArtifact {
  return {
    url: 'https://example.test/clara-tui-linux-x64',
    sha256: createHash('sha256').update(bytes).digest('hex'),
    size: bytes.length,
  }
}

function writeKeepVersionsConfig(configDir: string, keepVersions: number): void {
  writeRegistryConfig(
    { ...defaultRegistryConfig(), install: { keepVersions } },
    { path: join(configDir, 'config.json') }
  )
}

async function installTuiVersion(options: {
  root: string
  version: string
  configDir?: string
}): Promise<void> {
  const bytes = Buffer.from(`terminal-${options.version}`)
  const dataDir = join(options.root, 'data')
  const configDir = options.configDir ?? join(options.root, 'config')
  mkdirSync(dataDir, { recursive: true })
  await installTui({
    version: options.version,
    artifact: artifact(bytes),
    cacheDir: join(options.root, 'cache'),
    dataDir,
    configDir,
    binDir: join(options.root, 'bin'),
    platform: { platform: 'linux', arch: 'x64', isMusl: () => false },
    fetchImpl: (async () =>
      new Response(bytes, {
        status: 200,
        headers: { 'content-length': String(bytes.length) },
      })) as typeof fetch,
  })
}

describe('terminal release', () => {
  it('maps the host platform with musl support', () => {
    expect(tuiPlatformKey({ platform: 'linux', arch: 'x64', isMusl: () => true })).toBe(
      'linux-x64-musl'
    )
    expect(tuiPlatformKey({ platform: 'darwin', arch: 'arm64' })).toBe('darwin-arm64')
    expect(tuiPlatformKey({ platform: 'aix', arch: 'x64' })).toBeUndefined()
  })

  it('rejects a machine with no terminal target', async () => {
    await expect(
      installTui({
        version: '0.2.0',
        artifact: artifact(Buffer.from('tui')),
        cacheDir: join(root, 'cache'),
        dataDir: join(root, 'data'),
        configDir: join(root, 'config'),
        platform: { platform: 'aix', arch: 'x64' },
      })
    ).rejects.toBeInstanceOf(TuiUnavailableError)
  })

  it('prunes older terminal versions and keeps the active one by default', async () => {
    for (const version of ['0.1.0', '0.2.0', '0.3.0', '0.4.0']) {
      await installTuiVersion({ root, version })
    }

    const versions = join(root, 'data', 'tui', 'versions')
    expect(readdirSync(versions).sort()).toEqual(['0.2.0', '0.3.0', '0.4.0'])
    expect(existsSync(join(versions, '0.4.0', 'clara-tui'))).toBe(true)
    expect(readTuiInstallInfo(join(root, 'config'))?.version).toBe('0.4.0')
  })

  it('honors install.keepVersions for terminal retention', async () => {
    const configDir = join(root, 'config')
    writeKeepVersionsConfig(configDir, 2)
    for (const version of ['0.1.0', '0.2.0', '0.3.0', '0.4.0']) {
      await installTuiVersion({ root, version, configDir })
    }

    const versions = join(root, 'data', 'tui', 'versions')
    expect(readdirSync(versions).sort()).toEqual(['0.3.0', '0.4.0'])
  })

  it('keeps an active older terminal version while pruning the oldest', async () => {
    for (const version of ['0.1.0', '0.2.0', '0.3.0', '0.4.0']) {
      await installTuiVersion({ root, version })
    }
    await installTuiVersion({ root, version: '0.1.0' })

    const versions = join(root, 'data', 'tui', 'versions')
    expect(readdirSync(versions).sort()).toEqual(['0.1.0', '0.3.0', '0.4.0'])
    expect(existsSync(join(versions, '0.1.0', 'clara-tui'))).toBe(true)
  })

  it('installs, links, reports, and removes the terminal binary', async () => {
    const bytes = Buffer.from('terminal-bytes')
    const dataDir = join(root, 'data')
    const configDir = join(root, 'config')
    const binDir = join(root, 'bin')

    const info = await installTui({
      version: '0.2.0',
      artifact: artifact(bytes),
      cacheDir: join(root, 'cache'),
      dataDir,
      configDir,
      binDir,
      registryId: 'dev',
      registryUrl: 'https://dev.example.test/v1',
      platform: { platform: 'linux', arch: 'x64', isMusl: () => false },
      fetchImpl: (async () =>
        new Response(bytes, {
          status: 200,
          headers: { 'content-length': String(bytes.length) },
        })) as typeof fetch,
    })

    expect(info.version).toBe('0.2.0')
    expect(info.platform).toBe('linux-x64')
    expect(info.registryId).toBe('dev')
    expect(info.registryUrl).toBe('https://dev.example.test/v1')
    expect(existsSync(info.path)).toBe(true)
    expect(readFileSync(info.path)).toEqual(bytes)
    expect(existsSync(join(binDir, 'clara-tui'))).toBe(true)
    expect(readTuiInstallInfo(configDir)).toMatchObject({
      version: '0.2.0',
      registryId: 'dev',
      registryUrl: 'https://dev.example.test/v1',
    })
    expect(tuiStatus(configDir)).toMatchObject({ installed: true, version: '0.2.0' })

    expect(uninstallTui({ configDir, dataDir, binDir })).toBe(true)
    expect(existsSync(join(binDir, 'clara-tui'))).toBe(false)
    expect(existsSync(join(dataDir, 'tui'))).toBe(false)
    expect(readTuiInstallInfo(configDir)).toBeUndefined()
    expect(tuiStatus(configDir)).toEqual({ installed: false })
  })
})
