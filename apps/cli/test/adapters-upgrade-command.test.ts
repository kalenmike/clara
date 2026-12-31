import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegistrySet } from '@clara/registry'

const mocks = vi.hoisted(() => ({
  upgradeAdapter: vi.fn(),
  checkAdapterUpgrade: vi.fn(),
  createRegistrySet: vi.fn(),
}))

vi.mock('../src/adapters/install.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/adapters/install.ts')>()
  return {
    ...actual,
    upgradeAdapter: mocks.upgradeAdapter,
    checkAdapterUpgrade: mocks.checkAdapterUpgrade,
  }
})

vi.mock('../src/registry/set.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/registry/set.ts')>()
  return { ...actual, createRegistrySet: mocks.createRegistrySet }
})

import { runAdapters } from '../src/commands/adapters.ts'
import { saveAdapterRecord } from '../src/adapters/state.ts'
import { readComposition, setAdapterIntent } from '../src/lifecycle/composition.ts'
import { readCliRegistryConfig, writeCliRegistryConfig } from '../src/registry/config.ts'
import { resolvePaths } from '../src/paths.ts'

const DEV_URL = 'http://127.0.0.1:8799/v1'
const saved = {
  config: process.env.CLARA_CONFIG_DIR,
  data: process.env.CLARA_DATA_DIR,
  cache: process.env.CLARA_CACHE_DIR,
}
let dir: string
const fakeRegistrySet = {
  sourceIds: ['official', 'dev'],
  disabledSourceIds: [],
  resolve: vi.fn(),
} as unknown as RegistrySet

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

function saveHostAdapter(kind: 'opencode' | 'claude' | 'pi', version = '1.0.0'): void {
  const paths = resolvePaths()
  saveAdapterRecord(
    {
      kind,
      version,
      platform: 'linux-x64',
      path: join(paths.dataDir, 'adapters', kind, version),
      installedAt: '2026-01-01T00:00:00.000Z',
    },
    paths
  )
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
  dir = mkdtempSync(join(tmpdir(), 'clara-adapters-upgrade-'))
  process.env.CLARA_CONFIG_DIR = join(dir, 'config')
  process.env.CLARA_DATA_DIR = join(dir, 'data')
  process.env.CLARA_CACHE_DIR = join(dir, 'cache')
  vi.clearAllMocks()
  mocks.createRegistrySet.mockReturnValue(fakeRegistrySet)
  mocks.upgradeAdapter.mockResolvedValue({
    kind: 'opencode',
    from: '1.0.0',
    to: '2.0.0',
    changed: true,
  })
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

describe('clara adapters upgrade routing', () => {
  it('routes kind-first upgrade with registry and --no-start options', async () => {
    saveHostAdapter('opencode')
    setAdapterIntent(resolvePaths(), 'opencode', true)
    configureDev()
    const output = captureConsole()
    let code: number
    try {
      code = await runAdapters(['opencode', 'upgrade', '--registry', 'dev', '--no-start', '--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.upgradeAdapter).toHaveBeenCalledWith(
      'opencode',
      expect.objectContaining({
        registry: fakeRegistrySet,
        paths: expect.objectContaining({ configDir: join(dir, 'config') }),
        captureOutput: true,
        disableLoginService: expect.any(Function),
      }),
      { start: false, registryId: 'dev' }
    )
    expect(readComposition(resolvePaths()).adapters.opencode).toBe(true)
    expect(JSON.parse(output.logs.join('\n'))).toEqual([
      { kind: 'opencode', from: '1.0.0', to: '2.0.0', changed: true },
    ])
  })

  it('routes old adapters upgrade <kind> and reports an explicit same-version reinstall', async () => {
    saveHostAdapter('opencode', '1.2.3')
    setAdapterIntent(resolvePaths(), 'opencode', true)
    mocks.upgradeAdapter.mockResolvedValue({
      kind: 'opencode',
      from: '1.2.3',
      to: '1.2.3',
      changed: false,
      reinstalled: true,
    })
    const output = captureConsole()
    let code: number
    try {
      code = await runAdapters(['upgrade', 'opencode', '--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.upgradeAdapter).toHaveBeenCalledWith(
      'opencode',
      expect.objectContaining({ registry: fakeRegistrySet }),
      { start: true }
    )
    expect(JSON.parse(output.logs.join('\n'))).toEqual([
      { kind: 'opencode', from: '1.2.3', to: '1.2.3', changed: false, reinstalled: true },
    ])
    expect(readComposition(resolvePaths()).adapters.opencode).toBe(true)
  })

  it('upgrades every installed adapter without changing which ones are desired', async () => {
    saveHostAdapter('opencode')
    saveHostAdapter('claude')
    setAdapterIntent(resolvePaths(), 'opencode', true)
    mocks.upgradeAdapter.mockImplementation(async (kind: string) => ({
      kind,
      from: '1.0.0',
      to: '2.0.0',
      changed: true,
    }))
    const output = captureConsole()
    let code: number
    try {
      code = await runAdapters(['upgrade', '--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.upgradeAdapter.mock.calls.map((call) => [call[0], call[2]])).toEqual([
      ['opencode', { start: true }],
      ['claude', { start: false }],
    ])
    expect(readComposition(resolvePaths()).adapters).toMatchObject({
      opencode: true,
      claude: false,
    })
    expect(JSON.parse(output.logs.join('\n'))).toEqual([
      { kind: 'opencode', from: '1.0.0', to: '2.0.0', changed: true },
      { kind: 'claude', from: '1.0.0', to: '2.0.0', changed: true },
    ])
  })

  it('handles the old route with no installed adapters', async () => {
    const output = captureConsole()
    let code: number
    try {
      code = await runAdapters(['upgrade', '--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.upgradeAdapter).not.toHaveBeenCalled()
    expect(JSON.parse(output.logs.join('\n'))).toEqual([])
  })

  it('rejects an unconfigured --registry before upgrading', async () => {
    saveHostAdapter('opencode')
    await expect(
      runAdapters(['opencode', 'upgrade', '--registry', 'missing', '--json'])
    ).rejects.toThrow('not configured')
    expect(mocks.upgradeAdapter).not.toHaveBeenCalled()
  })

  it('skips a lower active candidate by default with an explanation', async () => {
    saveHostAdapter('opencode', '2.0.0')
    const note =
      'The active registry latest for opencode is 1.0.0 from official, older than the installed ' +
      '2.0.0. Run `clara adapters upgrade opencode --allow-downgrade` to replace it.'
    mocks.upgradeAdapter.mockResolvedValue({
      kind: 'opencode',
      from: '2.0.0',
      to: '1.0.0',
      changed: false,
      downgrade: true,
      skipped: true,
      note,
    })

    const human = captureConsole()
    let code: number
    try {
      code = await runAdapters(['opencode', 'upgrade'])
    } finally {
      human.restore()
    }
    expect(code).toBe(0)
    expect(mocks.upgradeAdapter).toHaveBeenCalledWith(
      'opencode',
      expect.objectContaining({ registry: fakeRegistrySet }),
      { start: false }
    )
    const logs = human.logs.join('\n')
    expect(logs).toContain('skipped')
    expect(logs).toContain('clara adapters upgrade opencode --allow-downgrade')
    expect(logs).not.toContain('up to date')

    const output = captureConsole()
    try {
      code = await runAdapters(['opencode', 'upgrade', '--json'])
    } finally {
      output.restore()
    }
    expect(code).toBe(0)
    expect(JSON.parse(output.logs.join('\n'))).toEqual([
      expect.objectContaining({
        kind: 'opencode',
        from: '2.0.0',
        to: '1.0.0',
        changed: false,
        downgrade: true,
        skipped: true,
      }),
    ])
  })

  it('requires --yes for an adapter downgrade outside a TTY', async () => {
    saveHostAdapter('opencode', '2.0.0')
    mocks.checkAdapterUpgrade.mockResolvedValue({
      kind: 'opencode',
      installed: '2.0.0',
      latest: '1.0.0',
      available: false,
      downgrade: true,
      source: 'official',
    })
    const output = captureConsole()
    let code: number
    try {
      code = await runAdapters(['opencode', 'upgrade', '--allow-downgrade', '--json'])
    } finally {
      output.restore()
    }
    expect(code).toBe(1)
    expect(mocks.upgradeAdapter).not.toHaveBeenCalled()
    expect(JSON.parse(output.logs.join('\n'))).toMatchObject({
      schemaVersion: 1,
      status: 'confirmation-required',
      error: expect.stringContaining('--yes'),
      downgrades: [
        expect.objectContaining({
          kind: 'opencode',
          installed: '2.0.0',
          latest: '1.0.0',
          downgrade: true,
        }),
      ],
    })
  })

  it('applies an adapter downgrade with --allow-downgrade --yes and reports downgraded', async () => {
    saveHostAdapter('opencode', '2.0.0')
    setAdapterIntent(resolvePaths(), 'opencode', true)
    mocks.checkAdapterUpgrade.mockResolvedValue({
      kind: 'opencode',
      installed: '2.0.0',
      latest: '1.0.0',
      available: false,
      downgrade: true,
      source: 'official',
    })
    mocks.upgradeAdapter.mockResolvedValue({
      kind: 'opencode',
      from: '2.0.0',
      to: '1.0.0',
      changed: true,
      downgrade: true,
      downgraded: true,
    })

    const human = captureConsole()
    let code: number
    try {
      code = await runAdapters(['opencode', 'upgrade', '--allow-downgrade', '--yes'])
    } finally {
      human.restore()
    }
    expect(code).toBe(0)
    expect(mocks.upgradeAdapter).toHaveBeenCalledWith(
      'opencode',
      expect.objectContaining({ registry: fakeRegistrySet }),
      { start: true, allowDowngrade: true }
    )
    expect(human.logs.join('\n')).toContain('downgraded')

    const output = captureConsole()
    try {
      code = await runAdapters(['opencode', 'upgrade', '--allow-downgrade', '--yes', '--json'])
    } finally {
      output.restore()
    }
    expect(code).toBe(0)
    expect(JSON.parse(output.logs.join('\n'))).toEqual([
      expect.objectContaining({
        kind: 'opencode',
        from: '2.0.0',
        to: '1.0.0',
        changed: true,
        downgrade: true,
        downgraded: true,
      }),
    ])
  })

  it('reports a container upgrade refusal and exits non-zero', async () => {
    mocks.upgradeAdapter.mockRejectedValue(
      new Error(
        'The opencode adapter runs in container clara-adapter-opencode. ' +
          'Rebuild and recreate the container to upgrade it.'
      )
    )
    const output = captureConsole()
    let code: number
    try {
      code = await runAdapters(['opencode', 'upgrade', '--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    expect(JSON.parse(output.logs.join('\n'))).toEqual([
      {
        kind: 'opencode',
        changed: false,
        error:
          'The opencode adapter runs in container clara-adapter-opencode. ' +
          'Rebuild and recreate the container to upgrade it.',
      },
    ])
  })
})
