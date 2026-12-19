import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DEV_SOURCE_ID,
  OFFICIAL_SOURCE_ID,
  readRegistryConfig,
  writeRegistryConfig,
} from '@clara/registry'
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
  it('errors when no dev source is configured', () => {
    const fx = fixture()
    try {
      expect(() => configureDevRegistrySource({ publicKey: 'first-key', env: fx.env })).toThrow(
        'No registry source named "dev" is configured. Add a registry called "dev" before using --configure-dev.'
      )
      const config = readRegistryConfig({ env: fx.env })
      expect(config.registries[OFFICIAL_SOURCE_ID]).toBeDefined()
      expect(config.registries[DEV_SOURCE_ID]).toBeUndefined()
    } finally {
      fx.cleanup()
    }
  })

  it('updates only the public key of an existing dev source', () => {
    const fx = fixture()
    try {
      const config = readRegistryConfig({ env: fx.env })
      config.registries[DEV_SOURCE_ID] = {
        url: 'http://127.0.0.1:9000/v1',
        priority: 7,
        trusted: false,
        enabled: false,
        publicKey: 'second-key',
      }
      writeRegistryConfig(config, { env: fx.env })

      const updated = configureDevRegistrySource({ publicKey: 'third-key', env: fx.env })
      const after = readRegistryConfig({ env: fx.env })
      expect(after.registries[OFFICIAL_SOURCE_ID]).toBeDefined()
      expect(after.registries[DEV_SOURCE_ID]).toEqual({
        url: 'http://127.0.0.1:9000/v1',
        priority: 7,
        trusted: false,
        enabled: false,
        publicKey: 'third-key',
      })
      expect(updated.source).toEqual({
        id: DEV_SOURCE_ID,
        url: 'http://127.0.0.1:9000/v1',
        priority: 7,
        trusted: false,
        enabled: false,
        publicKey: 'third-key',
      })
      expect(updated.path).toBe(join(fx.env.CLARA_CONFIG_DIR, 'config.json'))
    } finally {
      fx.cleanup()
    }
  })
})

describe('dev registry source config seeding', () => {
  it('seeds the official source when updating an existing dev source without it', () => {
    const fx = fixture()
    try {
      mkdirSync(fx.env.CLARA_CONFIG_DIR, { recursive: true })
      writeFileSync(
        join(fx.env.CLARA_CONFIG_DIR, 'config.json'),
        `${JSON.stringify(
          {
            schemaVersion: 1,
            registries: {
              dev: {
                url: 'http://127.0.0.1:8799/v1',
                priority: 1000,
                trusted: true,
                enabled: true,
              },
            },
          },
          null,
          2
        )}\n`
      )

      configureDevRegistrySource({ publicKey: 'first-key', env: fx.env })
      const after = readRegistryConfig({ env: fx.env })
      expect(after.registries[OFFICIAL_SOURCE_ID]).toBeDefined()
      expect(after.registries[DEV_SOURCE_ID]).toEqual({
        url: 'http://127.0.0.1:8799/v1',
        priority: 1000,
        trusted: true,
        enabled: true,
        publicKey: 'first-key',
      })
    } finally {
      fx.cleanup()
    }
  })
})
