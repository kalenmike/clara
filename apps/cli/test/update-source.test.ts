import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  RegistryCandidate,
  RegistryQuery,
  RegistryResolution,
  RegistrySet,
} from '@clara/registry'
import { readCliRegistryConfig, writeCliRegistryConfig } from '../src/registry/config.ts'

const DEV_URL = 'http://127.0.0.1:8799/v1'

const mocks = vi.hoisted(() => ({
  checkForUpdate: vi.fn(),
  applyUpdate: vi.fn(),
  installLatest: vi.fn(),
  applyLocalArchive: vi.fn(),
  rollback: vi.fn(),
  createRegistrySet: vi.fn(),
  resolve: vi.fn(),
}))

vi.mock('@clara/release', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@clara/release')>()
  return {
    ...actual,
    checkForUpdate: mocks.checkForUpdate,
    applyUpdate: mocks.applyUpdate,
    installLatest: mocks.installLatest,
    applyLocalArchive: mocks.applyLocalArchive,
    rollback: mocks.rollback,
  }
})

vi.mock('../src/registry/set.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/registry/set.ts')>()
  return { ...actual, createRegistrySet: mocks.createRegistrySet }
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
    url: DEV_URL,
    priority: 1000,
    trusted: true,
    enabled: true,
    publicKey: 'dev-key',
    ...overrides,
  } as typeof config.registries.dev
  writeCliRegistryConfig(config)
}

function checkResult(version = '0.1.6-dev.1', available = true) {
  return {
    current: '0.1.5',
    available,
    platform: 'linux-x64',
    artifact: {
      url: `${DEV_URL}/artifacts/core/clara.tar.gz`,
      sha256: 'a'.repeat(64),
      size: 1,
    },
    manifest: { version },
  }
}

function candidate(version = '0.1.6-dev.1'): RegistryCandidate {
  return {
    source: 'dev',
    section: 'core',
    product: 'clara',
    version,
    priority: 1000,
    trusted: true,
    signed: true,
    stale: false,
    fromCache: false,
    sourceUrl: DEV_URL,
    package: {
      schemaVersion: 1,
      section: 'core',
      product: 'clara',
      name: 'Clara',
      latest: version,
      versions: {},
    },
    manifest: {
      schemaVersion: 1,
      section: 'core',
      product: 'clara',
      version,
      artifacts: {},
    },
    manifestUrl: `${DEV_URL}/core/clara/${version}.json`,
    artifacts: {},
    target: 'linux-x64',
    themes: [],
    plugins: [],
    matchedPlugins: [],
    selected: true,
  }
}

function resolution(value: RegistryCandidate): RegistryResolution {
  return {
    query: { section: 'core', product: 'clara' },
    queryText: 'core/clara',
    ambiguous: false,
    coordinates: ['core/clara'],
    candidate: value,
    selected: value,
    candidates: [value],
    shadowed: [],
    ignored: [],
    sources: ['official', 'dev'],
  }
}

function fakeSet(): RegistrySet {
  return {
    sourceIds: ['official', 'dev'],
    disabledSourceIds: [],
    resolve: mocks.resolve,
  } as unknown as RegistrySet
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
  mocks.createRegistrySet.mockReturnValue(fakeSet())
  mocks.resolve.mockImplementation(async (input: RegistryQuery | string) => {
    if (typeof input === 'string') throw new Error(`unexpected query string ${input}`)
    if (input.section === 'core') return resolution(candidate())
    throw new Error(`unexpected query ${input.section ?? ''}/${input.product}`)
  })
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

describe('clara update', () => {
  it('checks from the selected source, prints the upgrade table, and never applies', async () => {
    configureDev()
    const output = captureConsole()
    let code: number
    try {
      code = await runUpdateCommand(['--registry', 'dev', '--check'])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.resolve).toHaveBeenCalledWith(
      expect.objectContaining({ registry: 'dev', section: 'core', product: 'clara' })
    )
    expect(mocks.checkForUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: DEV_URL, publicKey: 'dev-key' })
    )
    const text = output.logs.join('\n')
    expect(text).toContain('COMPONENT')
    expect(text).toContain('clara')
    expect(text).toContain('0.1.5')
    expect(text).toContain('0.1.6-dev.1')
    expect(text).toContain('dev')
    expect(text).toContain('clara upgrade --registry dev')
    expect(output.errors).toEqual([])
    expect(mocks.applyUpdate).not.toHaveBeenCalled()
    expect(mocks.installLatest).not.toHaveBeenCalled()
    expect(mocks.applyLocalArchive).not.toHaveBeenCalled()
    expect(mocks.rollback).not.toHaveBeenCalled()
  })

  it('resolves the configured winning source for a bare update', async () => {
    configureDev()
    mocks.resolve.mockImplementation(async (input: RegistryQuery | string) => {
      if (typeof input === 'string') throw new Error(`unexpected query string ${input}`)
      if (input.section === 'core') return resolution(candidate('0.1.5'))
      throw new Error(`unexpected query ${input.section ?? ''}/${input.product}`)
    })
    mocks.checkForUpdate.mockResolvedValue(checkResult('0.1.5', false))
    const output = captureConsole()
    let code: number
    try {
      code = await runUpdateCommand(['--check'])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.resolve.mock.calls[0]?.[0]).not.toHaveProperty('registry')
    expect(mocks.checkForUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: DEV_URL, publicKey: 'dev-key' })
    )
    expect(output.logs.join('\n')).toContain('All up to date.')
    expect(output.errors).toEqual([])
  })

  it('prints the JSON report schema', async () => {
    configureDev()
    const output = captureConsole()
    let code: number
    try {
      code = await runUpdateCommand(['--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    const report = JSON.parse(output.logs.join('\n')) as {
      schemaVersion: number
      allUpToDate: boolean
      upgrades: Array<Record<string, unknown>>
      components: Array<Record<string, unknown>>
    }
    expect(report).toMatchObject({
      schemaVersion: 1,
      allUpToDate: false,
      upgrades: [
        {
          kind: 'core',
          name: 'clara',
          installed: '0.1.5',
          latest: '0.1.6-dev.1',
          available: true,
          source: 'dev',
          sourceUrl: DEV_URL,
        },
      ],
    })
    expect(report.components).toHaveLength(1)
  })

  it('explains downgrade drift with the exact opt-in command', async () => {
    configureDev()
    mocks.resolve.mockImplementation(async (input: RegistryQuery | string) => {
      if (typeof input === 'string') throw new Error(`unexpected query string ${input}`)
      if (input.section === 'core') return resolution(candidate('0.1.5'))
      throw new Error(`unexpected query ${input.section ?? ''}/${input.product}`)
    })
    mocks.checkForUpdate.mockResolvedValue({
      ...checkResult('0.1.5', false),
      current: '0.2.0',
    })

    const output = captureConsole()
    let code: number
    try {
      code = await runUpdateCommand(['--registry', 'dev'])
    } finally {
      output.restore()
    }
    expect(code).toBe(0)
    const text = output.logs.join('\n')
    expect(text).toContain('clara is installed at 0.2.0')
    expect(text).toContain('active registry latest is 0.1.5 from dev')
    expect(text).toContain('clara upgrade --allow-downgrade --registry dev')
    expect(text).not.toContain('All up to date.')

    const jsonOutput = captureConsole()
    try {
      code = await runUpdateCommand(['--json'])
    } finally {
      jsonOutput.restore()
    }
    expect(code).toBe(0)
    const report = JSON.parse(jsonOutput.logs.join('\n')) as {
      allUpToDate: boolean
      upgrades: unknown[]
      components: Array<Record<string, unknown>>
    }
    expect(report.allUpToDate).toBe(false)
    expect(report.upgrades).toEqual([])
    expect(report.components[0]).toMatchObject({
      kind: 'core',
      installed: '0.2.0',
      latest: '0.1.5',
      available: false,
      downgrade: true,
      source: 'dev',
    })
  })

  it('reports a component check error in JSON and exits non-zero', async () => {
    configureDev()
    mocks.resolve.mockRejectedValueOnce(new Error('registry down'))
    const output = captureConsole()
    let code: number
    try {
      code = await runUpdateCommand(['--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    const report = JSON.parse(output.logs.join('\n')) as {
      schemaVersion: number
      allUpToDate: boolean
      upgrades: unknown[]
      components: Array<{ kind: string; error?: string }>
    }
    expect(report.schemaVersion).toBe(1)
    expect(report.allUpToDate).toBe(false)
    expect(report.upgrades).toEqual([])
    expect(report.components[0]).toMatchObject({ kind: 'core', error: 'registry down' })
  })

  it('prints a JSON error when the registry selection is invalid', async () => {
    const output = captureConsole()
    let code: number
    try {
      code = await runUpdateCommand(['--registry', 'missing', '--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    const error = JSON.parse(output.logs.join('\n')) as { schemaVersion: number; error: string }
    expect(error.schemaVersion).toBe(1)
    expect(error.error).toContain('not configured')
    expect(mocks.checkForUpdate).not.toHaveBeenCalled()
  })

  it('rejects missing, disabled, unsigned, and combined source options before checking', async () => {
    const output = captureConsole()
    try {
      expect(await runUpdateCommand(['--registry', 'missing', '--check'])).toBe(1)
      configureDev({ enabled: false })
      expect(await runUpdateCommand(['--registry', 'dev', '--check'])).toBe(1)
      configureDev({ publicKey: undefined })
      expect(await runUpdateCommand(['--registry', 'dev', '--check'])).toBe(1)
      configureDev()
      await expect(
        runUpdateCommand(['--registry', 'dev', '--base-url', DEV_URL, '--check'])
      ).rejects.toThrow('unknown option: --base-url')
    } finally {
      output.restore()
    }

    const errors = output.errors.join('\n')
    expect(errors).toContain('not configured')
    expect(errors).toContain('disabled')
    expect(errors).toContain('no signing key configured')
    expect(mocks.checkForUpdate).not.toHaveBeenCalled()
  })

  it('rejects install flags that moved to clara upgrade', async () => {
    const moved: Array<[string[], RegExp]> = [
      [['--rollback'], /move --rollback to `clara upgrade`/],
      [
        ['--file', 'archive.tar.gz', '--version', '0.2.0'],
        /move --file, --version to `clara upgrade`/,
      ],
      [['--version', '0.2.0'], /move --version to `clara upgrade`/],
      [['--no-restart'], /move --no-restart to `clara upgrade`/],
    ]
    for (const [args, pattern] of moved) {
      await expect(runUpdateCommand(args)).rejects.toThrow(pattern)
    }
    await expect(runUpdateCommand(['--force'])).rejects.toThrow('unknown option: --force')
    expect(mocks.createRegistrySet).not.toHaveBeenCalled()
  })
})
