import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createDevRegistrySource,
  DEFAULT_REGISTRY_URL,
  defaultRegistryConfig,
  OFFICIAL_SOURCE_ID,
  officialRegistryUrl,
  readRegistryConfig,
  registryConfigPath,
  validateRegistryConfig,
  withOfficialRegistryOverride,
  writeRegistryConfig,
  type RegistryConfig,
} from '../src/config.ts'
import { officialRegistryRootUrl } from '../src/defaults.ts'
import { normalizeRegistryBaseUrl } from '../src/url.ts'

const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-registry-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('registry config', () => {
  it('ships the official hosted source', () => {
    const config = defaultRegistryConfig()
    expect(config.schemaVersion).toBe(1)
    expect(config.registries[OFFICIAL_SOURCE_ID]).toEqual({
      url: DEFAULT_REGISTRY_URL,
      priority: 100,
      trusted: true,
      enabled: true,
    })
  })

  it('seeds a missing config atomically with owner-only permissions', () => {
    const path = join(tempDir(), 'config.json')
    const config = readRegistryConfig({ path })
    expect(config.registries[OFFICIAL_SOURCE_ID]?.url).toBe(DEFAULT_REGISTRY_URL)
    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(config)
  })

  it('round-trips a config and normalizes URLs', () => {
    const path = join(tempDir(), 'config.json')
    const config: RegistryConfig = {
      schemaVersion: 1,
      registries: {
        official: {
          url: `${DEFAULT_REGISTRY_URL}/`,
          priority: 100,
          trusted: true,
          enabled: true,
        },
        dev: createDevRegistrySource('http://localhost:8799'),
      },
    }
    writeRegistryConfig(config, { path })
    const read = readRegistryConfig({ path })
    expect(read.registries.dev?.url).toBe('http://localhost:8799/v1')
    expect(read.registries.dev?.priority).toBe(1000)
  })

  it('resolves the config path from CLARA_CONFIG_DIR', () => {
    const dir = tempDir()
    expect(registryConfigPath({ CLARA_CONFIG_DIR: dir })).toBe(join(dir, 'config.json'))
  })

  it('reads the official URL from the environment or the baked default', () => {
    expect(officialRegistryUrl({})).toBe(DEFAULT_REGISTRY_URL)
    expect(
      officialRegistryUrl({ CLARA_REGISTRY_URL: '  https://registry.example.test/v1  ' })
    ).toBe('https://registry.example.test/v1')
    expect(
      officialRegistryRootUrl({ CLARA_REGISTRY_URL: 'https://registry.example.test/v1/' })
    ).toBe('https://registry.example.test')
  })

  it('normalizes a CLARA_REGISTRY_URL override to a /v1 base', () => {
    expect(officialRegistryUrl({ CLARA_REGISTRY_URL: 'http://127.0.0.1:8799' })).toBe(
      'http://127.0.0.1:8799/v1'
    )
    expect(officialRegistryUrl({ CLARA_REGISTRY_URL: 'https://registry.example.test/v1/' })).toBe(
      'https://registry.example.test/v1'
    )
  })

  it('overrides the official source without persisting the environment value', () => {
    const path = join(tempDir(), 'config.json')
    const config = readRegistryConfig({ path })
    const overridden = withOfficialRegistryOverride(config, {
      CLARA_REGISTRY_URL: 'https://registry.example.test/',
    })

    expect(overridden.registries[OFFICIAL_SOURCE_ID]?.url).toBe('https://registry.example.test/v1')
    expect(config.registries[OFFICIAL_SOURCE_ID]?.url).toBe(DEFAULT_REGISTRY_URL)
    expect(readRegistryConfig({ path }).registries[OFFICIAL_SOURCE_ID]?.url).toBe(
      DEFAULT_REGISTRY_URL
    )
    expect(() =>
      withOfficialRegistryOverride(config, { CLARA_REGISTRY_URL: 'http://example.test/v1' })
    ).toThrow(/HTTPS/)
  })

  it('rejects invalid configs with a field path', () => {
    expect(() => validateRegistryConfig({ schemaVersion: 2, registries: {} })).toThrow(
      /schemaVersion must be 1/
    )
    expect(() =>
      validateRegistryConfig({
        schemaVersion: 1,
        registries: { Bad: source() },
      })
    ).toThrow(/registries\.Bad/)
    expect(() =>
      validateRegistryConfig({
        schemaVersion: 1,
        registries: { official: source({ url: 'http://example.test/v1' }) },
      })
    ).toThrow(/HTTPS/)
    expect(() =>
      validateRegistryConfig({
        schemaVersion: 1,
        registries: { official: source({ url: 'https://example.test/v1?x=1' }) },
      })
    ).toThrow(/query/)
    expect(() =>
      validateRegistryConfig({
        schemaVersion: 1,
        registries: { official: source({ url: 'https://user:pass@example.test/v1' }) },
      })
    ).toThrow(/credentials/)
    expect(() =>
      validateRegistryConfig({
        schemaVersion: 1,
        registries: { official: source({ priority: 1.5 }) },
      })
    ).toThrow(/priority/)
    expect(() => validateRegistryConfig({ schemaVersion: 1, registries: {} })).toThrow(
      /must not be empty/
    )
  })

  it('accepts HTTPS and loopback HTTP and appends /v1', () => {
    expect(normalizeRegistryBaseUrl('https://registry.example.test/v1/')).toBe(
      'https://registry.example.test/v1'
    )
    expect(normalizeRegistryBaseUrl('https://registry.example.test')).toBe(
      'https://registry.example.test/v1'
    )
    expect(normalizeRegistryBaseUrl('http://127.0.0.1:8799')).toBe('http://127.0.0.1:8799/v1')
    expect(normalizeRegistryBaseUrl('http://[::1]:8799/v1')).toBe('http://[::1]:8799/v1')
    expect(() => normalizeRegistryBaseUrl('http://192.168.1.2/v1')).toThrow(/HTTPS/)
  })
})

function source(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    url: DEFAULT_REGISTRY_URL,
    priority: 100,
    trusted: true,
    enabled: true,
    ...overrides,
  }
}
