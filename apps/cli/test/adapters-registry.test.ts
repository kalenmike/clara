import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { OFFICIAL_SOURCE_ID, DEFAULT_REGISTRY_URL } from '@clara/registry'
import {
  bakedReleasePublicKey,
  ensureOfficialSource,
  readCliRegistryConfig,
  withOfficialPublicKey,
} from '../src/registry/config.ts'

const roots: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clara-cli-registry-'))
  roots.push(dir)
  return dir
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('CLI registry config', () => {
  it('seeds the official source on first read', () => {
    const env = { CLARA_CONFIG_DIR: tempDir() }
    const config = readCliRegistryConfig({ env })
    expect(config.registries[OFFICIAL_SOURCE_ID]?.url).toBe(DEFAULT_REGISTRY_URL)
    expect(config.registries[OFFICIAL_SOURCE_ID]?.enabled).toBe(true)
  })

  it('injects the baked public key without persisting it', () => {
    const env = { CLARA_CONFIG_DIR: tempDir() }
    const config = readCliRegistryConfig({ env })
    expect(config.registries[OFFICIAL_SOURCE_ID]?.publicKey).toBeUndefined()
    const withKey = withOfficialPublicKey(config, {
      ...env,
      CLARA_RELEASE_PUBLIC_KEY: 'test-key',
    })
    expect(withKey.registries[OFFICIAL_SOURCE_ID]?.publicKey).toBe('test-key')
    expect(readCliRegistryConfig({ env }).registries[OFFICIAL_SOURCE_ID]?.publicKey).toBeUndefined()
  })

  it('restores a missing official source and ignores an empty key', () => {
    const config = ensureOfficialSource({
      schemaVersion: 1,
      registries: {
        dev: { url: 'http://127.0.0.1:8799/v1', priority: 1000, trusted: true, enabled: true },
      },
    })
    expect(config.registries[OFFICIAL_SOURCE_ID]?.url).toBe(DEFAULT_REGISTRY_URL)
    expect(Object.keys(config.registries)).toEqual([OFFICIAL_SOURCE_ID, 'dev'])
    expect(bakedReleasePublicKey({ CLARA_RELEASE_PUBLIC_KEY: '  ' })).toBeUndefined()
  })
})
