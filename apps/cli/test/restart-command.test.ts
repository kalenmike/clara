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
  installLatest: vi.fn(),
  checkForUpdate: vi.fn(),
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
    installLatest: mocks.installLatest,
    checkForUpdate: mocks.checkForUpdate,
  }
})

import { installCore } from '../src/commands/install.ts'
import { runUpdateCommand } from '../src/commands/release.ts'

const BINARY = '/versions/0.2.0/clara'
const saved = {
  config: process.env.CLARA_CONFIG_DIR,
  data: process.env.CLARA_DATA_DIR,
  cache: process.env.CLARA_CACHE_DIR,
}
let dir: string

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
  mocks.installLatest.mockResolvedValue({ version: '0.2.0', binary: BINARY })
  mocks.checkForUpdate.mockResolvedValue({
    current: '0.1.0',
    available: true,
    platform: 'linux-x64',
    artifact: { url: 'https://example.test/clara.tar.gz', sha256: 'a'.repeat(64), size: 1 },
    manifest: { version: '0.2.0' },
  })
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  restore('CLARA_CONFIG_DIR', saved.config)
  restore('CLARA_DATA_DIR', saved.data)
  restore('CLARA_CACHE_DIR', saved.cache)
})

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

function coreCandidate(version = '0.2.0'): RegistryCandidate {
  const artifact = { url: 'https://example.test/clara.tar.gz', sha256: 'a'.repeat(64), size: 1 }
  return {
    source: 'official',
    provider: 'clara',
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
      provider: 'clara',
      product: 'clara',
      name: 'Clara',
      latest: version,
      versions: {},
    },
    manifest: {
      schemaVersion: 1,
      section: 'core',
      provider: 'clara',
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

describe('clara update restart', () => {
  it('passes the installed binary and reports success only when it restarts', async () => {
    const output = captureConsole()
    try {
      await expect(runUpdateCommand(['--force'])).resolves.toBe(0)
    } finally {
      output.restore()
    }

    expect(mocks.restartStack).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
      binary: BINARY,
    })
    expect(mocks.refresh).toHaveBeenCalledWith(
      expect.objectContaining({ fallbackExecPath: BINARY, detach: true })
    )
    expect(output.logs.join('\n')).toContain('Restarted the Clara stack.')
    expect(output.errors).toEqual([])
  })

  it('returns non-zero and reports the next action when the restart fails', async () => {
    mocks.restartStack.mockResolvedValue(1)
    const output = captureConsole()
    let code: number
    try {
      code = await runUpdateCommand(['--force'])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    expect(output.logs.join('\n')).not.toContain('Restarted the Clara stack.')
    expect(output.errors.join('\n')).toContain('did not restart')
    expect(output.errors.join('\n')).toContain('clara restart')
  })
})

describe('clara install core restart', () => {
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
})

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}
