import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runAdapterCli, type AdapterDefinition } from '../src/index.ts'
import { adapterPaths } from '../src/paths.ts'
import { writeAdapterPid } from '../src/service.ts'

let root: string
let env: Record<string, string>
let originalEnv: NodeJS.ProcessEnv

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'clara-adapter-cli-'))
  env = {
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_ADAPTER_CONFIG_DIR: join(root, 'config', 'adapters', 'fake'),
    CLARA_ADAPTER_DATA_DIR: join(root, 'data', 'adapters', 'fake'),
  }
  originalEnv = { ...process.env }
  Object.assign(process.env, env)
})

afterEach(() => {
  for (const key of Object.keys(env)) delete process.env[key]
  Object.assign(process.env, originalEnv)
  rmSync(root, { recursive: true, force: true })
})

function definition(probe: () => Promise<{ ok: boolean; code: string; latencyMs: number }>) {
  const adapter: AdapterDefinition<{ fake: { url: string } }> = {
    name: 'fake',
    version: '0.1.0',
    label: 'Fake',
    capabilities: {},
    paths: adapterPaths('fake', process.env),
    probe,
    createApp: () => {
      throw new Error('serve should not start')
    },
    describe: () => ({ url: 'http://127.0.0.1:1' }),
    resolveHarness: async () => ({ fake: { url: 'http://127.0.0.1:1' } }),
  }
  return adapter
}

describe('adapter CLI command selection', () => {
  it('prints help and exits non-zero on a bare invocation without starting serve', async () => {
    const probe = vi.fn(async () => ({ ok: true, code: 'ok', latencyMs: 0 }))
    const adapter = definition(probe)
    const previousExitCode = process.exitCode
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    process.exitCode = undefined
    try {
      await runAdapterCli(adapter, [])
      expect(process.exitCode).toBe(2)
      const printed = log.mock.calls.map((call) => String(call[0])).join('\n')
      expect(printed).toContain('Usage:')
      expect(printed).toContain('clara-adapter-fake')
      expect(probe).not.toHaveBeenCalled()
      expect(existsSync(adapter.paths.pidPath)).toBe(false)
      expect(existsSync(adapter.paths.statePath)).toBe(false)
    } finally {
      log.mockRestore()
      process.exitCode = previousExitCode
    }
  })

  it('refuses to serve alongside a live adapter process from the pid file', async () => {
    const probe = vi.fn(async () => ({ ok: true, code: 'ok', latencyMs: 0 }))
    const adapter = definition(probe)
    writeAdapterPid(adapter.paths, process.ppid)

    await expect(runAdapterCli(adapter, ['serve'])).rejects.toThrow(
      `adapter is already running (pid ${process.ppid})`
    )
    expect(probe).not.toHaveBeenCalled()
    expect(readFileSync(adapter.paths.pidPath, 'utf8').trim()).toBe(String(process.ppid))
    expect(existsSync(adapter.paths.statePath)).toBe(false)
  })
})
