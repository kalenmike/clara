import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resolvePaths, type ClaraPaths } from '../src/paths.ts'
import {
  activateVersion,
  compareVersions,
  pruneVersionDirectories,
  pruneVersions,
  readInstallInfo,
  stageBinary,
  writeInstallInfo,
} from '../src/version-store.ts'

let root: string
let paths: ClaraPaths
let binDir: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'clara-store-'))
  paths = resolvePaths({
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
  } as NodeJS.ProcessEnv)
  binDir = join(root, 'bin')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('version comparison', () => {
  it('orders releases and prereleases', () => {
    expect(compareVersions('0.2.0', '0.1.9')).toBeGreaterThan(0)
    expect(compareVersions('0.2.0', '0.2.0')).toBe(0)
    expect(compareVersions('0.2.0-beta.1', '0.2.0')).toBeLessThan(0)
    expect(compareVersions('0.2.0-beta.2', '0.2.0-beta.1')).toBeGreaterThan(0)
    expect(compareVersions('0.2.0-beta.10', '0.2.0-beta.9')).toBeGreaterThan(0)
  })
})

describe('version store', () => {
  it('stages a binary and activates it through the bin directory', () => {
    const staged = stageBinary(paths, '0.2.0', Buffer.from('binary'))
    expect(readFileSync(staged, 'utf8')).toBe('binary')
    const active = activateVersion(paths, '0.2.0', binDir)
    expect(readFileSync(active, 'utf8')).toBe('binary')
  })

  it('records the current and previous versions', () => {
    writeInstallInfo(paths, {
      schemaVersion: 1,
      version: '0.2.0',
      channel: 'stable',
      installedAt: new Date().toISOString(),
      source: 'test',
      registryId: 'dev',
      registryUrl: 'https://dev.example.test/v1',
      previous: '0.1.0',
    })
    expect(readInstallInfo(paths)).toMatchObject({
      version: '0.2.0',
      previous: '0.1.0',
      registryId: 'dev',
      registryUrl: 'https://dev.example.test/v1',
    })
  })

  it('prunes versions that are not kept', () => {
    stageBinary(paths, '0.1.0', Buffer.from('old'))
    stageBinary(paths, '0.2.0', Buffer.from('new'))
    pruneVersions(paths, ['0.2.0'])
    expect(() => readFileSync(join(paths.dataDir, 'versions', '0.1.0', 'clara'))).toThrow()
  })

  it('refuses to activate a missing version', () => {
    expect(() => activateVersion(paths, '9.9.9', binDir)).toThrow()
  })

  it('keeps protected and newest versions up to the limit', () => {
    const versions = join(paths.dataDir, 'versions')
    for (const version of ['0.1.0', '0.2.0', '0.3.0', '0.4.0', '0.5.0']) {
      mkdirSync(join(versions, version), { recursive: true })
    }
    const removed = pruneVersionDirectories(versions, { limit: 3, keep: ['0.2.0'] })
    expect(removed.sort()).toEqual(['0.1.0', '0.3.0'])
    expect(existsSync(join(versions, '0.2.0'))).toBe(true)
    expect(existsSync(join(versions, '0.4.0'))).toBe(true)
    expect(existsSync(join(versions, '0.5.0'))).toBe(true)
    expect(existsSync(join(versions, '0.1.0'))).toBe(false)
    expect(existsSync(join(versions, '0.3.0'))).toBe(false)
  })

  it('keeps protected entries even when they exceed the limit', () => {
    const versions = join(paths.dataDir, 'versions')
    for (const version of ['0.1.0', '0.2.0', '0.3.0']) {
      mkdirSync(join(versions, version), { recursive: true })
    }
    const removed = pruneVersionDirectories(versions, {
      limit: 1,
      keep: ['0.1.0', '0.2.0'],
    })
    expect(removed).toEqual(['0.3.0'])
    expect(existsSync(join(versions, '0.1.0'))).toBe(true)
    expect(existsSync(join(versions, '0.2.0'))).toBe(true)
  })

  it('ignores non-version directories and files', () => {
    const versions = join(paths.dataDir, 'versions')
    for (const dir of ['0.1.0', '0.2.0', 'prompts', 'modes', 'telemetry']) {
      mkdirSync(join(versions, dir), { recursive: true })
    }
    writeFileSync(join(versions, 'README.md'), 'x')
    writeFileSync(join(versions, '0.9.0'), 'not a directory')
    const removed = pruneVersionDirectories(versions, { limit: 1, keep: ['prompts'] })
    expect(removed).toEqual(['0.1.0'])
    for (const kept of ['0.2.0', 'prompts', 'modes', 'telemetry', 'README.md', '0.9.0']) {
      expect(existsSync(join(versions, kept)), kept).toBe(true)
    }
  })

  it('is a no-op when the directory is missing', () => {
    expect(pruneVersionDirectories(join(root, 'missing'), { limit: 2, keep: ['0.1.0'] })).toEqual(
      []
    )
  })

  it('normalizes limits below one and keeps only protected versions', () => {
    const versions = join(paths.dataDir, 'versions')
    for (const version of ['0.1.0', '0.2.0']) {
      mkdirSync(join(versions, version), { recursive: true })
    }
    expect(pruneVersionDirectories(versions, { limit: 0, keep: ['0.1.0'] })).toEqual(['0.2.0'])
    expect(existsSync(join(versions, '0.1.0'))).toBe(true)
  })

  it('pruneVersions accepts an optional limit', () => {
    const versions = join(paths.dataDir, 'versions')
    for (const version of ['0.1.0', '0.2.0', '0.3.0']) {
      mkdirSync(join(versions, version), { recursive: true })
    }
    pruneVersions(paths, ['0.2.0'], 2)
    expect(existsSync(join(versions, '0.2.0'))).toBe(true)
    expect(existsSync(join(versions, '0.3.0'))).toBe(true)
    expect(existsSync(join(versions, '0.1.0'))).toBe(false)
  })
})

describe('install info corruption', () => {
  it('ignores a malformed file', () => {
    mkdirSync(join(root, 'config'), { recursive: true })
    writeFileSync(join(root, 'config', 'install.json'), '{')
    expect(readInstallInfo(paths)).toBeUndefined()
  })
})
