import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DesktopUnavailableError,
  desktopArtifact,
  desktopArtifactType,
  desktopPlatformKey,
  desktopStatus,
  installDesktop,
  readDesktopInstallInfo,
  uninstallDesktop,
} from '../src/release/desktop.ts'
import { defaultRegistryConfig, writeRegistryConfig } from '@clara/registry'
import type { ReleaseArtifact } from '@clara/release'

const installScript = fileURLToPath(new URL('../../desktop/scripts/install.mjs', import.meta.url))

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'clara-desktop-'))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function artifact(bytes: Buffer, overrides: Partial<ReleaseArtifact> = {}): ReleaseArtifact {
  return {
    url: 'https://example.test/Clara.AppImage',
    sha256: createHash('sha256').update(bytes).digest('hex'),
    size: bytes.length,
    ...overrides,
  }
}

function writeKeepVersionsConfig(configDir: string, keepVersions: number): void {
  writeRegistryConfig(
    { ...defaultRegistryConfig(), install: { keepVersions } },
    { path: join(configDir, 'config.json') }
  )
}

async function installAppImage(options: {
  root: string
  version: string
  configDir?: string
}): Promise<void> {
  const bytes = Buffer.from(`appimage-${options.version}`)
  const home = join(options.root, 'home')
  const configDir = options.configDir ?? join(options.root, 'config')
  mkdirSync(home, { recursive: true })
  await installDesktop({
    version: options.version,
    artifact: artifact(bytes),
    cacheDir: join(options.root, 'cache'),
    dataDir: join(options.root, 'data'),
    configDir,
    binDir: join(options.root, 'bin'),
    homeDir: home,
    platform: 'linux-x64',
    fetchImpl: (async () =>
      new Response(bytes, {
        status: 200,
        headers: { 'content-length': String(bytes.length) },
      })) as typeof fetch,
    run: () => ({ status: 0, stdout: '', stderr: '' }),
  })
}

describe('desktop release', () => {
  it('maps host platforms and excludes musl', () => {
    expect(desktopPlatformKey({ platform: 'linux', arch: 'x64', isMusl: () => false })).toBe(
      'linux-x64'
    )
    expect(
      desktopPlatformKey({ platform: 'linux', arch: 'x64', isMusl: () => true })
    ).toBeUndefined()
    expect(desktopPlatformKey({ platform: 'darwin', arch: 'arm64' })).toBe('darwin-arm64')
  })

  it('infers the installer type from the registry artifact URL', () => {
    expect(desktopArtifactType('https://example.test/Clara_0.2.0_amd64.AppImage')).toBe('appimage')
    expect(desktopArtifactType('https://example.test/Clara_0.2.0_aarch64.dmg')).toBe('dmg')
    expect(desktopArtifactType('https://example.test/Clara_0.2.0_x64-setup.exe')).toBe('nsis')
    expect(desktopArtifactType('https://example.test/Clara_0.2.0_x64.msi')).toBe('msi')
    expect(desktopArtifactType('https://example.test/clara-desktop')).toBe('binary')
    expect(desktopArtifactType('https://example.test/Clara.tar.gz')).toBeUndefined()
  })

  it('reports an artifact without a known installer type', () => {
    const value = artifact(Buffer.from('appimage'), { url: 'https://example.test/Clara.tar.gz' })
    expect(() => desktopArtifact(value, 'linux-x64')).toThrow(DesktopUnavailableError)
  })

  it('rejects a Linux binary artifact on another platform', () => {
    const value = artifact(Buffer.from('binary'), { url: 'https://example.test/clara-desktop' })
    expect(() => desktopArtifact(value, 'darwin-arm64')).toThrow(DesktopUnavailableError)
  })

  it('prunes older AppImage versions and keeps the active one by default', async () => {
    for (const version of ['0.1.0', '0.2.0', '0.3.0', '0.4.0']) {
      await installAppImage({ root, version })
    }

    const versions = join(root, 'data', 'desktop', 'versions')
    expect(readdirSync(versions).sort()).toEqual(['0.2.0', '0.3.0', '0.4.0'])
    expect(existsSync(join(versions, '0.4.0', 'Clara.AppImage'))).toBe(true)
    expect(readDesktopInstallInfo(join(root, 'config'))?.version).toBe('0.4.0')
  })

  it('honors install.keepVersions for AppImage retention', async () => {
    const configDir = join(root, 'config')
    writeKeepVersionsConfig(configDir, 2)
    for (const version of ['0.1.0', '0.2.0', '0.3.0', '0.4.0']) {
      await installAppImage({ root, version, configDir })
    }

    const versions = join(root, 'data', 'desktop', 'versions')
    expect(readdirSync(versions).sort()).toEqual(['0.3.0', '0.4.0'])
  })

  it('keeps an active older AppImage version while pruning the oldest', async () => {
    for (const version of ['0.1.0', '0.2.0', '0.3.0', '0.4.0']) {
      await installAppImage({ root, version })
    }
    await installAppImage({ root, version: '0.1.0' })

    const versions = join(root, 'data', 'desktop', 'versions')
    expect(readdirSync(versions).sort()).toEqual(['0.1.0', '0.3.0', '0.4.0'])
    expect(existsSync(join(versions, '0.1.0', 'Clara.AppImage'))).toBe(true)
  })

  it('installs and removes the Linux AppImage integration', async () => {
    const bytes = Buffer.from('appimage-bytes')
    const value = artifact(bytes)
    const home = join(root, 'home')
    const dataDir = join(root, 'data')
    const configDir = join(root, 'config')
    const binDir = join(root, 'bin')
    mkdirSync(home, { recursive: true })

    const info = await installDesktop({
      version: '0.2.0',
      artifact: value,
      cacheDir: join(root, 'cache'),
      dataDir,
      configDir,
      binDir,
      homeDir: home,
      platform: 'linux-x64',
      registryId: 'dev',
      registryUrl: 'https://dev.example.test/v1',
      fetchImpl: (async () =>
        new Response(bytes, {
          status: 200,
          headers: { 'content-length': String(bytes.length) },
        })) as typeof fetch,
      run: () => ({ status: 0, stdout: '', stderr: '' }),
    })

    expect(info.version).toBe('0.2.0')
    expect(info.type).toBe('appimage')
    expect(info.registryId).toBe('dev')
    expect(info.registryUrl).toBe('https://dev.example.test/v1')
    expect(readDesktopInstallInfo(configDir)).toMatchObject({
      registryId: 'dev',
      registryUrl: 'https://dev.example.test/v1',
    })
    expect(existsSync(join(binDir, 'clara-desktop'))).toBe(true)
    expect(existsSync(join(home, '.local', 'share', 'applications', 'clara.desktop'))).toBe(true)
    expect(
      readFileSync(join(home, '.local', 'share', 'applications', 'clara.desktop'), 'utf8')
    ).toContain('Exec=')
    expect(desktopStatus(configDir)).toMatchObject({ installed: true, version: '0.2.0' })

    expect(
      uninstallDesktop({
        configDir,
        dataDir,
        binDir,
        homeDir: home,
        run: () => ({ status: 0, stdout: '', stderr: '' }),
      })
    ).toBe(true)
    expect(existsSync(join(binDir, 'clara-desktop'))).toBe(false)
    expect(readDesktopInstallInfo(configDir)).toBeUndefined()
  })

  it('installs and removes a Linux registry binary', async () => {
    const bytes = Buffer.from('binary-bytes')
    const value = artifact(bytes, { url: 'https://example.test/clara-desktop' })
    const home = join(root, 'home')
    const dataDir = join(root, 'data')
    const configDir = join(root, 'config')
    const binDir = join(root, 'bin')
    mkdirSync(home, { recursive: true })

    const info = await installDesktop({
      version: '0.2.0',
      artifact: value,
      cacheDir: join(root, 'cache'),
      dataDir,
      configDir,
      binDir,
      homeDir: home,
      platform: 'linux-x64',
      registryId: 'dev',
      registryUrl: 'https://dev.example.test/v1',
      fetchImpl: (async () =>
        new Response(bytes, {
          status: 200,
          headers: { 'content-length': String(bytes.length) },
        })) as typeof fetch,
      run: () => ({ status: 0, stdout: '', stderr: '' }),
    })

    expect(info).toMatchObject({
      version: '0.2.0',
      type: 'binary',
      path: join(binDir, 'clara-desktop'),
      registryId: 'dev',
      registryUrl: 'https://dev.example.test/v1',
    })
    expect(readFileSync(join(binDir, 'clara-desktop'))).toEqual(bytes)
    expect(existsSync(join(binDir, 'clara-desktop'))).toBe(true)
    expect(existsSync(join(home, '.local', 'share', 'applications', 'clara.desktop'))).toBe(true)
    expect(
      readFileSync(join(home, '.local', 'share', 'applications', 'clara.desktop'), 'utf8')
    ).toContain(`Exec=${join(binDir, 'clara-desktop')}`)
    expect(desktopStatus(configDir)).toMatchObject({ installed: true, version: '0.2.0' })
    expect(readDesktopInstallInfo(configDir)).toMatchObject({ type: 'binary' })

    expect(
      uninstallDesktop({
        configDir,
        dataDir,
        binDir,
        homeDir: home,
        run: () => ({ status: 0, stdout: '', stderr: '' }),
      })
    ).toBe(true)
    expect(existsSync(join(binDir, 'clara-desktop'))).toBe(false)
    expect(readDesktopInstallInfo(configDir)).toBeUndefined()
  })

  it.runIf(process.platform === 'linux')(
    'replaces the registry record on a checkout install',
    () => {
      const home = join(root, 'home')
      const configDir = join(root, 'config')
      const source = join(root, 'build')
      const binary = join(home, '.local', 'bin', 'clara-desktop')
      mkdirSync(source, { recursive: true })
      mkdirSync(configDir, { recursive: true })
      writeFileSync(join(source, 'clara-desktop'), 'binary')
      writeFileSync(
        join(configDir, 'desktop.json'),
        JSON.stringify({
          schemaVersion: 1,
          version: '9.9.9',
          path: binary,
          type: 'appimage',
          registryId: 'dev',
        })
      )
      const script = (...args: string[]) =>
        spawnSync(process.execPath, [installScript, ...args], {
          encoding: 'utf8',
          env: {
            PATH: '',
            HOME: home,
            XDG_CONFIG_HOME: join(home, '.config'),
            CLARA_CONFIG_DIR: configDir,
          },
        })

      expect(script('--from', source, '--prefix', join(root, 'side')).status).toBe(0)
      expect(readDesktopInstallInfo(configDir)?.version).toBe('9.9.9')

      expect(script('--from', source).status).toBe(0)
      const info = readDesktopInstallInfo(configDir)
      expect(info).toMatchObject({ type: 'binary', path: binary })
      expect(info?.version).not.toBe('9.9.9')
      expect(info).not.toHaveProperty('registryId')
      expect(desktopStatus(configDir).installed).toBe(true)

      expect(uninstallDesktop({ configDir, dataDir: root, binDir: root, homeDir: home })).toBe(true)
      expect(existsSync(binary)).toBe(false)

      expect(script('--from', source).status).toBe(0)
      expect(script('--uninstall').status).toBe(0)
      expect(readDesktopInstallInfo(configDir)).toBeUndefined()
    }
  )
})
