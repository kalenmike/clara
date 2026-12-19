import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEV_SOURCE_ID, OFFICIAL_SOURCE_ID, readRegistryConfig } from '@clara/registry'
import {
  configureDevRegistrySource,
  devSigningKeyPath,
  ensureDevSigningKey,
  readDevSigningKey,
} from '../src/dev-key.ts'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'clara-dev-key-'))
  const env = { CLARA_CONFIG_DIR: join(root, 'config') }
  return {
    root,
    env,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  }
}

describe('dev signing key', () => {
  it('creates a private key once and reuses it on later runs', () => {
    const fx = fixture()
    try {
      const first = ensureDevSigningKey({ env: fx.env })
      expect(first.path).toBe(devSigningKeyPath(fx.env))
      expect(first.key.asymmetricKeyType).toBe('ed25519')
      expect(first.publicKey.length).toBeGreaterThan(20)
      expect(statSync(first.path).mode & 0o777).toBe(0o600)

      const second = ensureDevSigningKey({ env: fx.env })
      expect(second.path).toBe(first.path)
      expect(second.publicKey).toBe(first.publicKey)
    } finally {
      fx.cleanup()
    }
  })

  it('rejects an existing file that is not an Ed25519 private key', () => {
    const fx = fixture()
    try {
      const path = devSigningKeyPath(fx.env)
      mkdirSync(join(fx.root, 'config'), { recursive: true })
      writeFileSync(path, 'not a key')
      expect(() => ensureDevSigningKey({ env: fx.env })).toThrow(/not a valid private key/)
      writeFileSync(path, 'not a key')
      expect(() => readDevSigningKey(path)).toThrow(/not a valid private key/)
    } finally {
      fx.cleanup()
    }
  })
})

describe('dev registry source config', () => {
  it('creates the dev source with the signing key and preserves existing settings', () => {
    const fx = fixture()
    try {
      const created = configureDevRegistrySource({
        url: 'http://127.0.0.1:8799/v1',
        publicKey: 'first-key',
        env: fx.env,
      })
      const initial = readRegistryConfig({ env: fx.env })
      expect(initial.registries[OFFICIAL_SOURCE_ID]).toBeDefined()
      expect(initial.registries[DEV_SOURCE_ID]).toEqual({
        url: 'http://127.0.0.1:8799/v1',
        priority: 1000,
        trusted: true,
        enabled: true,
        publicKey: 'first-key',
      })
      expect(created.source.id).toBe(DEV_SOURCE_ID)
      expect(created.path).toBe(join(fx.env.CLARA_CONFIG_DIR, 'config.json'))

      configureDevRegistrySource({
        url: 'http://127.0.0.1:9000',
        publicKey: 'second-key',
        env: fx.env,
      })
      const custom = readRegistryConfig({ env: fx.env })
      custom.registries[DEV_SOURCE_ID] = {
        url: 'http://127.0.0.1:9000/v1',
        priority: 7,
        trusted: false,
        enabled: false,
        publicKey: 'second-key',
      }
      // Re-read through the helper path by writing the customized config first.
      writeFileSync(
        join(fx.env.CLARA_CONFIG_DIR, 'config.json'),
        `${JSON.stringify(custom, null, 2)}\n`
      )
      configureDevRegistrySource({
        url: 'http://127.0.0.1:9001',
        publicKey: 'third-key',
        env: fx.env,
      })
      expect(readRegistryConfig({ env: fx.env }).registries[DEV_SOURCE_ID]).toEqual({
        url: 'http://127.0.0.1:9001/v1',
        priority: 7,
        trusted: false,
        enabled: false,
        publicKey: 'third-key',
      })
    } finally {
      fx.cleanup()
    }
  })
})
