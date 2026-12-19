import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
import type { ReleaseArtifact } from '@clara/release'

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
    expect(desktopArtifactType('https://example.test/Clara.tar.gz')).toBeUndefined()
  })

  it('reports an artifact without a known installer type', () => {
    const value = artifact(Buffer.from('appimage'), { url: 'https://example.test/Clara.tar.gz' })
    expect(() => desktopArtifact(value, 'linux-x64')).toThrow(DesktopUnavailableError)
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
})
