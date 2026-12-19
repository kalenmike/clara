import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegistryCandidate } from '@clara/registry'

const mocks = vi.hoisted(() => ({
  liveState: vi.fn(),
  restartStack: vi.fn(),
  refresh: vi.fn(),
  applyUpdate: vi.fn(),
  applyLocalArchive: vi.fn(),
  rollback: vi.fn(),
  installLatest: vi.fn(),
  checkForUpdate: vi.fn(),
  collectUpgradePlan: vi.fn(),
}))

vi.mock('../src/service/lifecycle.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/service/lifecycle.ts')>()
  return { ...actual, liveState: mocks.liveState, restartStack: mocks.restartStack }
})

vi.mock('../src/service-manager/refresh.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/service-manager/refresh.ts')>()
  return { ...actual, refreshInstalledLoginService: mocks.refresh }
})

vi.mock('@clara/release', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@clara/release')>()
  return {
    ...actual,
    applyUpdate: mocks.applyUpdate,
    applyLocalArchive: mocks.applyLocalArchive,
    rollback: mocks.rollback,
    installLatest: mocks.installLatest,
    checkForUpdate: mocks.checkForUpdate,
  }
})

vi.mock('../src/upgrades/plan.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/upgrades/plan.ts')>()
  return { ...actual, collectUpgradePlan: mocks.collectUpgradePlan }
})

vi.mock('../src/self.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/self.ts')>()
  return { ...actual, isCompiled: () => true }
})

import { installCore } from '../src/commands/install.ts'
import { runUpgradeCommand } from '../src/commands/upgrade.ts'

const BINARY = '/versions/0.2.0/clara'
const saved = {
  config: process.env.CLARA_CONFIG_DIR,
  data: process.env.CLARA_DATA_DIR,
  cache: process.env.CLARA_CACHE_DIR,
}
let dir: string

type LifecycleFailure = {
  kind: 'service' | 'adapter' | 'runner'
  name: string
  state: 'failed' | 'unreachable'
  desired: boolean
  already: boolean
  error?: string
}

function failRestartWith(failures: readonly LifecycleFailure[]): void {
  mocks.restartStack.mockImplementation(
    async (
      _paths: unknown,
      _ports: unknown,
      options?: { onFailure?: (items: readonly LifecycleFailure[]) => void }
    ) => {
      options?.onFailure?.(failures)
      return 1
    }
  )
}

function coreCandidate(version = '0.2.0'): RegistryCandidate {
  const artifact = { url: 'https://example.test/clara.tar.gz', sha256: 'a'.repeat(64), size: 1 }
  return {
    source: 'official',
    section: 'core',
    product: 'clara',
    version,
    priority: 100,
    trusted: true,
    signed: true,
    stale: false,
    fromCache: false,
    sourceUrl: 'https://example.test',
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
      artifacts: { 'linux-x64': artifact },
    },
    manifestUrl: `https://example.test/clara/${version}.json`,
    artifacts: { 'linux-x64': artifact },
    artifact,
    target: 'linux-x64',
    themes: [],
    plugins: [],
    matchedPlugins: [],
    selected: true,
  }
}

function coreEntry(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'core',
    name: 'clara',
    installed: '0.1.0',
    latest: '0.2.0',
    available: true,
    source: 'dev',
    sourceUrl: 'https://dev.example.test/v1',
    coreCheck: {
      current: '0.1.0',
      available: true,
      platform: 'linux-x64',
      artifact: {
        url: 'https://dev.example.test/v1/clara.tar.gz',
        sha256: 'a'.repeat(64),
        size: 1,
      },
      manifest: { version: '0.2.0' },
    },
    ...overrides,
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
  dir = mkdtempSync(join(tmpdir(), 'clara-restart-command-'))
  process.env.CLARA_CONFIG_DIR = join(dir, 'config')
  process.env.CLARA_DATA_DIR = join(dir, 'data')
  process.env.CLARA_CACHE_DIR = join(dir, 'cache')
  vi.clearAllMocks()
  mocks.liveState.mockReturnValue({})
  mocks.restartStack.mockResolvedValue(0)
  mocks.refresh.mockReturnValue({ kind: 'systemd', installed: true, changed: true, errors: [] })
  mocks.applyUpdate.mockResolvedValue({
    version: '0.2.0',
    binary: BINARY,
    previous: '0.1.0',
  })
  mocks.applyLocalArchive.mockResolvedValue({ version: '0.2.0', binary: BINARY })
  mocks.rollback.mockReturnValue({ version: '0.1.0', binary: BINARY, previous: '0.2.0' })
  mocks.installLatest.mockResolvedValue({ version: '0.2.0', binary: BINARY })
  mocks.checkForUpdate.mockResolvedValue({
    current: '0.1.0',
    available: true,
    platform: 'linux-x64',
    artifact: { url: 'https://example.test/clara.tar.gz', sha256: 'a'.repeat(64), size: 1 },
    manifest: { version: '0.2.0' },
  })
  mocks.collectUpgradePlan.mockResolvedValue({ entries: [coreEntry()], set: {} })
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

describe('clara upgrade core restart', () => {
  it('applies the core update, refreshes the login service, and restarts', async () => {
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand([])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.applyUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        check: expect.objectContaining({ current: '0.1.0' }),
        registryId: 'dev',
        registryUrl: 'https://dev.example.test/v1',
      })
    )
    expect(mocks.refresh).toHaveBeenCalledWith(
      expect.objectContaining({ fallbackExecPath: BINARY, detach: true })
    )
    expect(mocks.restartStack).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ binary: BINARY })
    )
    expect(output.logs.join('\n')).toContain('upgraded')
    expect(output.logs.join('\n')).not.toContain('All up to date.')
    expect(output.errors).toEqual([])
  })

  it('keeps the running stack on the old version with --no-restart and emits JSON', async () => {
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand(['--no-restart', '--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.restartStack).not.toHaveBeenCalled()
    expect(mocks.refresh).toHaveBeenCalledWith(
      expect.objectContaining({ fallbackExecPath: BINARY, detach: false })
    )
    const report = JSON.parse(output.logs.join('\n')) as {
      schemaVersion: number
      allUpToDate: boolean
      reports: Array<Record<string, unknown>>
    }
    expect(report.schemaVersion).toBe(1)
    expect(report.allUpToDate).toBe(false)
    expect(report.reports).toEqual([
      expect.objectContaining({
        kind: 'core',
        name: 'clara',
        status: 'upgraded',
        from: '0.1.0',
        to: '0.2.0',
      }),
    ])
  })

  it('does not restart a stopped stack', async () => {
    mocks.liveState.mockReturnValue(undefined)
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand([])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.restartStack).not.toHaveBeenCalled()
    expect(mocks.refresh).toHaveBeenCalledWith(expect.objectContaining({ detach: false }))
  })

  it('returns non-zero and reports the next action when the restart fails', async () => {
    mocks.restartStack.mockResolvedValue(1)
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand([])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    expect(output.logs.join('\n')).not.toContain('Restarted the Clara stack.')
    expect(output.errors.join('\n')).toContain('did not restart')
    expect(output.errors.join('\n')).toContain('clara restart')
  })

  it('reports a failed restart as a failed JSON report', async () => {
    mocks.restartStack.mockResolvedValue(1)
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand(['--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    const report = JSON.parse(output.logs.join('\n')) as {
      reports: Array<{ status: string; error?: string }>
    }
    expect(report.reports[0]).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('did not restart'),
    })
  })

  it('surfaces failed lifecycle items when the restart fails', async () => {
    failRestartWith([
      {
        kind: 'runner',
        name: 'hub',
        state: 'failed',
        desired: true,
        already: false,
        error: 'The engine is not reachable.',
      },
    ])
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand([])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    const errors = output.errors.join('\n')
    expect(errors).toContain('runner hub: The engine is not reachable.')
    expect(errors).toContain('did not restart')
    expect(errors).toContain('clara restart')
  })

  it('includes failed lifecycle items in a failed JSON report', async () => {
    failRestartWith([
      {
        kind: 'runner',
        name: 'hub',
        state: 'failed',
        desired: true,
        already: false,
        error: 'The engine is not reachable.',
      },
    ])
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand(['--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    const report = JSON.parse(output.logs.join('\n')) as {
      reports: Array<{ status: string; error?: string }>
    }
    expect(report.reports[0]).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('runner hub: The engine is not reachable.'),
    })
  })

  it('installs the archive from --file with --version and respects --no-restart', async () => {
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand([
        '--file',
        '/tmp/clara-0.2.0.tar.gz',
        '--version',
        '0.2.0',
        '--no-restart',
      ])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.applyLocalArchive).toHaveBeenCalledWith(
      expect.objectContaining({ archive: '/tmp/clara-0.2.0.tar.gz', version: '0.2.0' })
    )
    expect(mocks.refresh).toHaveBeenCalledWith(expect.objectContaining({ detach: false }))
    expect(mocks.restartStack).not.toHaveBeenCalled()
    expect(output.logs.join('\n')).toContain('Installed Clara 0.2.0')
  })

  it('rolls back and reports JSON when --rollback moves to clara upgrade', async () => {
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand(['--rollback', '--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.rollback).toHaveBeenCalledTimes(1)
    expect(mocks.refresh).toHaveBeenCalledWith(
      expect.objectContaining({ fallbackExecPath: BINARY, detach: true })
    )
    expect(mocks.restartStack).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ binary: BINARY })
    )
    expect(JSON.parse(output.logs.join('\n'))).toMatchObject({
      schemaVersion: 1,
      action: 'rollback',
      version: '0.1.0',
      restarted: true,
    })
  })
})

describe('clara install core restart', () => {
  it('records registry provenance from the resolved candidate source', async () => {
    const output = captureConsole()
    let code: number
    try {
      code = await installCore(
        coreCandidate(),
        { flags: new Set(), options: new Map(), positionals: [] },
        false
      )
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.installLatest).toHaveBeenCalledWith(
      expect.objectContaining({
        registryId: 'official',
        registryUrl: expect.any(String),
      })
    )
    expect(mocks.refresh).toHaveBeenCalled()
  })

  it('returns non-zero and reports the next action when the restart fails', async () => {
    mocks.restartStack.mockResolvedValue(1)
    const output = captureConsole()
    let code: number
    try {
      code = await installCore(
        coreCandidate(),
        { flags: new Set(), options: new Map(), positionals: [] },
        false
      )
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    expect(output.errors.join('\n')).toContain('did not restart')
    expect(output.logs.join('\n')).not.toContain('Restarted the Clara stack.')
  })

  it('reports a failed restart in JSON output and exits non-zero', async () => {
    mocks.restartStack.mockResolvedValue(1)
    const output = captureConsole()
    let code: number
    try {
      code = await installCore(
        coreCandidate(),
        { flags: new Set(), options: new Map(), positionals: [] },
        true
      )
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    const json = JSON.parse(output.logs.join('\n')) as { restarted?: boolean }
    expect(json.restarted).toBe(false)
  })

  it('surfaces failed lifecycle items when the core install restart fails', async () => {
    failRestartWith([
      {
        kind: 'runner',
        name: 'hub',
        state: 'failed',
        desired: true,
        already: false,
        error: 'The engine is not reachable.',
      },
    ])
    const output = captureConsole()
    let code: number
    try {
      code = await installCore(
        coreCandidate(),
        { flags: new Set(), options: new Map(), positionals: [] },
        false
      )
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    const errors = output.errors.join('\n')
    expect(errors).toContain('runner hub: The engine is not reachable.')
    expect(errors).toContain('did not restart')
  })

  it('includes failed lifecycle items in a failed core install JSON result', async () => {
    failRestartWith([
      {
        kind: 'runner',
        name: 'hub',
        state: 'failed',
        desired: true,
        already: false,
        error: 'The engine is not reachable.',
      },
    ])
    const output = captureConsole()
    let code: number
    try {
      code = await installCore(
        coreCandidate(),
        { flags: new Set(), options: new Map(), positionals: [] },
        true
      )
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    const json = JSON.parse(output.logs.join('\n')) as { restarted?: boolean; error?: string }
    expect(json.restarted).toBe(false)
    expect(json.error).toContain('runner hub: The engine is not reachable.')
  })
})
