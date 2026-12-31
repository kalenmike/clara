import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LifecycleResult } from '../src/lifecycle/index.ts'
import { saveAdapterRecord } from '../src/adapters/state.ts'
import { resolvePaths } from '../src/paths.ts'
import { applyColorChoice } from '../src/ui/color.ts'

const mocks = vi.hoisted(() => ({
  startAll: vi.fn(),
  stopAll: vi.fn(),
  restartAll: vi.fn(),
  startServices: vi.fn(),
  stopServices: vi.fn(),
  restartServices: vi.fn(),
  startAdapters: vi.fn(),
  stopAdapters: vi.fn(),
  restartAdapters: vi.fn(),
  startRunners: vi.fn(),
  stopRunners: vi.fn(),
  restartRunners: vi.fn(),
  openUrl: vi.fn(),
}))

vi.mock('../src/lifecycle/index.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lifecycle/index.ts')>()
  return {
    ...actual,
    startAll: mocks.startAll,
    stopAll: mocks.stopAll,
    restartAll: mocks.restartAll,
    startServices: mocks.startServices,
    stopServices: mocks.stopServices,
    restartServices: mocks.restartServices,
    startAdapters: mocks.startAdapters,
    stopAdapters: mocks.stopAdapters,
    restartAdapters: mocks.restartAdapters,
    startRunners: mocks.startRunners,
    stopRunners: mocks.stopRunners,
    restartRunners: mocks.restartRunners,
  }
})

vi.mock('../src/lifecycle/adapters.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lifecycle/adapters.ts')>()
  return {
    ...actual,
    startAdapters: mocks.startAdapters,
    stopAdapters: mocks.stopAdapters,
    restartAdapters: mocks.restartAdapters,
  }
})

vi.mock('../src/lifecycle/runners.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lifecycle/runners.ts')>()
  return {
    ...actual,
    startRunners: mocks.startRunners,
    stopRunners: mocks.stopRunners,
    restartRunners: mocks.restartRunners,
  }
})

vi.mock('../src/commands/open.ts', () => ({ openUrl: mocks.openUrl }))

import { runAdapters } from '../src/commands/adapters.ts'
import { runRunnerCommand } from '../src/commands/runner.ts'
import { runRestart, runServicesCommand, runStart, runStop } from '../src/commands/service.ts'

const roots: string[] = []
const original = new Map<string, string | undefined>()
const touched = [
  'CLARA_CONFIG_DIR',
  'CLARA_DATA_DIR',
  'CLARA_CACHE_DIR',
  'CLARA_RUNTIME_FILE',
  'CLARA_ENGINE_URL',
  'CLARA_ORCHESTRATION_URL',
  'CLARA_ENGINE_TOKEN',
  'CLARA_ORCHESTRATION_TOKEN',
  'CLARA_ENGINE_TOKEN_FILE',
  'CLARA_ORCHESTRATION_TOKEN_FILE',
  'CLARA_HOST_ACTION_LOCAL',
] as const

function isolateEnv(): void {
  for (const name of touched) if (!original.has(name)) original.set(name, process.env[name])
  const root = mkdtempSync(join(tmpdir(), 'clara-cli-commands-'))
  roots.push(root)
  process.env.CLARA_CONFIG_DIR = join(root, 'config')
  process.env.CLARA_DATA_DIR = join(root, 'data')
  process.env.CLARA_CACHE_DIR = join(root, 'cache')
  process.env.CLARA_RUNTIME_FILE = join(root, 'runtime.json')
  process.env.CLARA_HOST_ACTION_LOCAL = '1'
  process.env.CLARA_ENGINE_URL = 'http://127.0.0.1:1'
  delete process.env.CLARA_ORCHESTRATION_URL
  delete process.env.CLARA_ENGINE_TOKEN
  delete process.env.CLARA_ORCHESTRATION_TOKEN
  delete process.env.CLARA_ENGINE_TOKEN_FILE
  delete process.env.CLARA_ORCHESTRATION_TOKEN_FILE
}

function result(
  action: LifecycleResult['action'],
  scope: LifecycleResult['scope'],
  items: LifecycleResult['items'] = []
): LifecycleResult {
  return { action, scope, ok: true, code: 0, items, failures: [], survivors: [] }
}

function capture() {
  const logs: string[] = []
  const errors: string[] = []
  const log = vi.spyOn(console, 'log').mockImplementation((...parts) => {
    logs.push(parts.map(String).join(' '))
  })
  const error = vi.spyOn(console, 'error').mockImplementation((...parts) => {
    errors.push(parts.map(String).join(' '))
  })
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
  return {
    logs,
    errors,
    restore: () => {
      log.mockRestore()
      error.mockRestore()
      write.mockRestore()
    },
  }
}

beforeEach(() => {
  applyColorChoice('never')
  isolateEnv()
  vi.clearAllMocks()
  mocks.startAll.mockResolvedValue(result('start', 'all'))
  mocks.stopAll.mockResolvedValue(result('stop', 'all'))
  mocks.restartAll.mockResolvedValue(result('restart', 'all'))
  mocks.startServices.mockResolvedValue(result('start', 'services'))
  mocks.stopServices.mockResolvedValue(result('stop', 'services'))
  mocks.restartServices.mockResolvedValue(result('restart', 'services'))
  mocks.startAdapters.mockResolvedValue(result('start', 'adapters'))
  mocks.stopAdapters.mockResolvedValue(result('stop', 'adapters'))
  mocks.restartAdapters.mockResolvedValue(result('restart', 'adapters'))
  mocks.startRunners.mockResolvedValue(result('start', 'runners'))
  mocks.stopRunners.mockResolvedValue(result('stop', 'runners'))
  mocks.restartRunners.mockResolvedValue(result('restart', 'runners'))
})

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  for (const [name, value] of original) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  original.clear()
})

describe('top-level lifecycle routing', () => {
  it('uses the global lifecycle APIs with no resource targets', async () => {
    const captured = capture()
    try {
      expect(await runStart([])).toBe(0)
      expect(mocks.startAll).toHaveBeenCalledWith(expect.objectContaining({ foreground: false }))
      expect(await runStart(['--foreground'])).toBe(0)
      expect(mocks.startAll.mock.calls.at(-1)?.[0]).toMatchObject({ foreground: true })
      expect(await runStop([])).toBe(0)
      expect(mocks.stopAll).toHaveBeenCalled()
      expect(await runRestart([])).toBe(0)
      expect(mocks.restartAll).toHaveBeenCalledWith(expect.objectContaining({ foreground: false }))
      await expect(runStart(['engine'])).rejects.toThrow('does not accept targets')
      await expect(runStop(['engine'])).rejects.toThrow('does not accept targets')
      await expect(runRestart(['engine'])).rejects.toThrow('does not accept targets')
    } finally {
      captured.restore()
    }
  })
})

describe('services namespace lifecycle and open scoping', () => {
  it('routes scoped and global service actions through lifecycle APIs', async () => {
    const captured = capture()
    try {
      expect(await runServicesCommand(['engine', 'start'])).toBe(0)
      expect(mocks.startServices).toHaveBeenCalledWith(
        expect.objectContaining({ services: ['engine'], foreground: false })
      )
      expect(await runServicesCommand(['panel', 'stop'])).toBe(0)
      expect(mocks.stopServices).toHaveBeenCalledWith(
        expect.objectContaining({ services: ['panel'] })
      )
      expect(await runServicesCommand(['web', 'restart'])).toBe(0)
      expect(mocks.restartServices).toHaveBeenCalledWith(
        expect.objectContaining({ services: ['web'] })
      )
      expect(await runServicesCommand(['start'])).toBe(0)
      expect(mocks.startServices.mock.calls.at(-1)?.[0]).toMatchObject({
        services: ['engine', 'lab', 'panel', 'web'],
      })
      expect(await runServicesCommand(['stop'])).toBe(0)
      expect(mocks.stopServices.mock.calls.at(-1)?.[0]).toMatchObject({
        services: ['engine', 'lab', 'panel', 'web'],
      })
      expect(await runServicesCommand(['restart'])).toBe(0)
      expect(mocks.restartServices.mock.calls.at(-1)?.[0]).toMatchObject({
        services: ['engine', 'lab', 'panel', 'web'],
      })
      expect(captured.errors).toEqual([])
    } finally {
      captured.restore()
    }
  })

  it('opens panel, lab, and web directly or with status/start and rejects engine', async () => {
    const captured = capture()
    try {
      expect(await runServicesCommand(['panel', '--open'])).toBe(0)
      expect(mocks.openUrl).toHaveBeenLastCalledWith('http://127.0.0.1:8790')
      expect(await runServicesCommand(['lab', '--open'])).toBe(0)
      expect(mocks.openUrl).toHaveBeenLastCalledWith('http://127.0.0.1:8791')
      expect(await runServicesCommand(['web', '--open'])).toBe(0)
      expect(mocks.openUrl).toHaveBeenLastCalledWith('http://127.0.0.1:8080')
      expect(await runServicesCommand(['lab', 'status', '--open'])).toBe(0)
      expect(mocks.openUrl).toHaveBeenCalledTimes(4)
      expect(await runServicesCommand(['panel', 'start', '--open'])).toBe(0)
      expect(mocks.openUrl).toHaveBeenCalledTimes(5)

      expect(await runServicesCommand(['engine', '--open'])).toBe(2)
      expect(captured.errors.join('\n')).toContain('--open is not supported for engine')
      expect(await runServicesCommand(['engine', 'status', '--open'])).toBe(2)
      expect(mocks.openUrl).toHaveBeenCalledTimes(5)
    } finally {
      captured.restore()
    }
  })
})

describe('adapters namespace lifecycle', () => {
  it('updates intent through lifecycle APIs for global and scoped actions', async () => {
    saveAdapterRecord(
      {
        kind: 'opencode',
        version: '1.0.0',
        platform: 'linux-x64',
        path: '/tmp/opencode',
        installedAt: '2026-01-01T00:00:00.000Z',
      },
      resolvePaths()
    )
    const captured = capture()
    try {
      expect(await runAdapters(['start'])).toBe(0)
      expect(mocks.startAdapters).toHaveBeenLastCalledWith(
        expect.objectContaining({ paths: expect.anything() })
      )
      expect(mocks.startAdapters.mock.calls.at(-1)?.[0]).not.toHaveProperty('kinds')
      expect(await runAdapters(['stop'])).toBe(0)
      expect(mocks.stopAdapters).toHaveBeenLastCalledWith(
        expect.objectContaining({ paths: expect.anything() })
      )
      expect(mocks.stopAdapters.mock.calls.at(-1)?.[0]).not.toHaveProperty('kinds')
      expect(await runAdapters(['restart'])).toBe(0)
      expect(mocks.restartAdapters).toHaveBeenLastCalledWith(
        expect.objectContaining({ paths: expect.anything() })
      )
      expect(mocks.restartAdapters.mock.calls.at(-1)?.[0]).not.toHaveProperty('kinds')
      expect(await runAdapters(['opencode', 'start'])).toBe(0)
      expect(mocks.startAdapters).toHaveBeenLastCalledWith(
        expect.objectContaining({ kinds: ['opencode'] })
      )
      expect(await runAdapters(['opencode', 'stop'])).toBe(0)
      expect(mocks.stopAdapters).toHaveBeenLastCalledWith(
        expect.objectContaining({ kinds: ['opencode'] })
      )
      expect(await runAdapters(['stop', 'opencode'])).toBe(0)
      expect(mocks.stopAdapters).toHaveBeenLastCalledWith(
        expect.objectContaining({ kinds: ['opencode'] })
      )
    } finally {
      captured.restore()
    }
  })
})

describe('runners namespace lifecycle', () => {
  it('maps start, stop, and restart to scoped runner lifecycle calls', async () => {
    const captured = capture()
    try {
      expect(await runRunnerCommand(['start'])).toBe(0)
      expect(mocks.startRunners).toHaveBeenCalledWith(expect.objectContaining({ runners: ['hub'] }))
      expect(await runRunnerCommand(['stop'])).toBe(0)
      expect(mocks.stopRunners).toHaveBeenCalledWith(expect.objectContaining({ runners: ['hub'] }))
      expect(await runRunnerCommand(['restart'])).toBe(0)
      expect(mocks.restartRunners).toHaveBeenCalledWith(
        expect.objectContaining({ runners: ['hub'] })
      )
      await expect(runRunnerCommand(['logs'])).rejects.toThrow('unknown runners command')
    } finally {
      captured.restore()
    }
  })
})
