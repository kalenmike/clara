import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readCliRegistryConfig, writeCliRegistryConfig } from '../src/registry/config.ts'

const mocks = vi.hoisted(() => ({
  checkForUpdate: vi.fn(),
}))

vi.mock('@clara/release', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@clara/release')>()
  return { ...actual, checkForUpdate: mocks.checkForUpdate }
})

vi.mock('../src/service/lifecycle.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/service/lifecycle.ts')>()
  return { ...actual, liveState: vi.fn(() => undefined) }
})

import { runUpdateCommand } from '../src/commands/release.ts'

const saved = {
  config: process.env.CLARA_CONFIG_DIR,
  data: process.env.CLARA_DATA_DIR,
  cache: process.env.CLARA_CACHE_DIR,
}
let dir: string

function configureDev(overrides: Record<string, unknown> = {}) {
  const config = readCliRegistryConfig()
  config.registries.dev = {
    url: 'http://127.0.0.1:8799/v1',
    priority: 1000,
    trusted: true,
    enabled: true,
    publicKey: 'dev-key',
    ...overrides,
  } as typeof config.registries.dev
  writeCliRegistryConfig(config)
}

function checkResult(version = '0.1.6-dev.1') {
  return {
    current: '0.1.5',
    available: true,
    platform: 'linux-x64',
    artifact: {
      url: 'http://127.0.0.1:8799/v1/artifacts/core/clara.tar.gz',
      sha256: 'a'.repeat(64),
      size: 1,
    },
    manifest: { version },
  }
}

function captureConsole(): { logs: string[]; errors: string[]; restore: () => void } {
  const logs: string[] = []
  const errors: string[] = []
  const log = vi.spyOn(console, 'log').mockImplementation((...parts) => {
    logs.push(parts.map(String).join(' '))
  })
  const error = vi.spyOn(console, 'error').mockImplementation((...parts) => {
    errors.push(parts.map(String).join(' '))
  })
  return {
    logs,
    errors,
    restore: () => {
      log.mockRestore()
      error.mockRestore()
    },
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clara-update-source-'))
  process.env.CLARA_CONFIG_DIR = join(dir, 'config')
  process.env.CLARA_DATA_DIR = join(dir, 'data')
  process.env.CLARA_CACHE_DIR = join(dir, 'cache')
  vi.clearAllMocks()
  mocks.checkForUpdate.mockResolvedValue(checkResult())
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  restore('CLARA_CONFIG_DIR', saved.config)
  restore('CLARA_DATA_DIR', saved.data)
  restore('CLARA_CACHE_DIR', saved.cache)
})

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

describe('clara update --registry', () => {
  it('uses the selected source URL and signing key', async () => {
    configureDev()
    const output = captureConsole()
    let code: number
    try {
      code = await runUpdateCommand(['--registry', 'dev', '--check'])
    } finally {
      output.restore()
    }
    expect(code).toBe(0)
    expect(mocks.checkForUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: 'http://127.0.0.1:8799/v1', publicKey: 'dev-key' })
    )
    expect(output.logs.join('\n')).toContain('source    dev')
    expect(output.logs.join('\n')).toContain('clara update --registry dev')
  })

  it('keeps bare update on the official source', async () => {
    configureDev()
    mocks.checkForUpdate.mockResolvedValue({ ...checkResult('0.1.5'), available: false })
    const output = captureConsole()
    let code: number
    try {
      code = await runUpdateCommand(['--check'])
    } finally {
      output.restore()
    }
    expect(code).toBe(0)
    const options = mocks.checkForUpdate.mock.calls[0]![0] as {
      baseUrl: string
      publicKey?: string
    }
    expect(options.baseUrl).toContain('registry.kalenmichael.com')
    expect(options.publicKey).not.toBe('dev-key')
  })

  it('rejects unknown, disabled, and unsigned sources before downloading', async () => {
    const output = captureConsole()
    try {
      expect(await runUpdateCommand(['--registry', 'missing', '--check'])).toBe(1)
      configureDev({ enabled: false })
      expect(await runUpdateCommand(['--registry', 'dev', '--check'])).toBe(1)
      configureDev({ publicKey: undefined })
      expect(await runUpdateCommand(['--registry', 'dev', '--check'])).toBe(1)
      configureDev()
      expect(
        await runUpdateCommand([
          '--registry',
          'dev',
          '--base-url',
          'https://example.test/v1',
          '--check',
        ])
      ).toBe(1)
    } finally {
      output.restore()
    }
    expect(output.errors.join('\n')).toContain('not configured')
    expect(output.errors.join('\n')).toContain('disabled')
    expect(output.errors.join('\n')).toContain('no signing key configured')
    expect(output.errors.join('\n')).toContain('either --registry or --base-url')
    expect(mocks.checkForUpdate).not.toHaveBeenCalled()
  })
})
