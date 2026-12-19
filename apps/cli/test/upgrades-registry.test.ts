import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_REGISTRY_URL } from '@clara/registry'
import { readCliRegistryConfig, writeCliRegistryConfig } from '../src/registry/config.ts'
import {
  assertRegistrySelection,
  coreSourceForCandidate,
  errorText,
} from '../src/upgrades/registry.ts'

const DEV_URL = 'http://127.0.0.1:8799/v1'
const saved = {
  config: process.env.CLARA_CONFIG_DIR,
  data: process.env.CLARA_DATA_DIR,
  cache: process.env.CLARA_CACHE_DIR,
  registryUrl: process.env.CLARA_REGISTRY_URL,
}
let dir: string

function configureDev(overrides: Record<string, unknown> = {}): void {
  const config = readCliRegistryConfig()
  config.registries.dev = {
    url: DEV_URL,
    priority: 1000,
    trusted: true,
    enabled: true,
    publicKey: 'dev-key',
    ...overrides,
  } as typeof config.registries.dev
  writeCliRegistryConfig(config)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-upgrades-registry-'))
  process.env.CLARA_CONFIG_DIR = join(dir, 'config')
  process.env.CLARA_DATA_DIR = join(dir, 'data')
  process.env.CLARA_CACHE_DIR = join(dir, 'cache')
  delete process.env.CLARA_REGISTRY_URL
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  restore('CLARA_CONFIG_DIR', saved.config)
  restore('CLARA_DATA_DIR', saved.data)
  restore('CLARA_CACHE_DIR', saved.cache)
  restore('CLARA_REGISTRY_URL', saved.registryUrl)
})

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

describe('upgrade registry selection', () => {
  it('validates explicit registry ids', () => {
    expect(() => assertRegistrySelection(undefined)).not.toThrow()
    expect(() => assertRegistrySelection('official')).not.toThrow()
    configureDev()
    expect(() => assertRegistrySelection('dev')).not.toThrow()

    expect(() => assertRegistrySelection('missing')).toThrow('not configured')
    configureDev({ enabled: false })
    expect(() => assertRegistrySelection('dev')).toThrow('disabled')
  })

  it('resolves core sources and requires a signing key for non-official sources', () => {
    const official = coreSourceForCandidate('official')
    expect(official).toMatchObject({ id: 'official', url: DEFAULT_REGISTRY_URL })

    configureDev()
    expect(coreSourceForCandidate('dev')).toMatchObject({
      id: 'dev',
      url: DEV_URL,
      publicKey: 'dev-key',
      enabled: true,
    })

    configureDev({ publicKey: undefined })
    expect(() => coreSourceForCandidate('dev')).toThrow('no signing key configured')
    expect(() => coreSourceForCandidate('missing')).toThrow('not configured')
  })

  it('formats errors from causes', () => {
    expect(errorText(new Error('boom'))).toBe('boom')
    expect(errorText('plain')).toBe('plain')
  })
})
