import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defaultRegistryConfig, writeRegistryConfig } from '@clara/registry'
import { readAdapterRecords } from '@clara/adapter-state'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installLogPath, runAdapterCli, type AdapterDefinition } from '../src/index.ts'
import { adapterPaths } from '../src/paths.ts'
import type { AdapterConfig } from '../src/types.ts'

let root: string
let env: Record<string, string>
let originalArgv: string[]
let originalEnv: NodeJS.ProcessEnv

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'clara-adapter-cli-install-'))
  env = {
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_BIN_DIR: join(root, 'bin'),
    CLARA_ADAPTER_CONFIG_DIR: join(root, 'config', 'adapters', 'fake'),
    CLARA_ADAPTER_DATA_DIR: join(root, 'data', 'adapters', 'fake'),
  }
  originalArgv = process.argv
  originalEnv = { ...process.env }
  Object.assign(process.env, env)
})
afterEach(() => {
  process.argv = originalArgv
  for (const key of Object.keys(env)) delete process.env[key]
  Object.assign(process.env, originalEnv)
  rmSync(root, { recursive: true, force: true })
})

type Harness = { fake: { url: string } }

function definition(reportInstall = false, version = '0.1.0'): AdapterDefinition<Harness> {
  return {
    name: 'fake',
    version,
    label: 'Fake',
    capabilities: {},
    paths: adapterPaths('fake', process.env),
    probe: async () => ({ ok: true, code: 'ok', latencyMs: 0 }),
    createApp: () => {
      throw new Error('serve is not used in this test')
    },
    describe: () => ({ url: 'http://127.0.0.1:1' }),
    resolveHarness: async () => ({ fake: { url: 'http://127.0.0.1:1' } }),
    install: async (_args, helpers) => {
      helpers.writeConfig({
        wsUrl: 'ws://127.0.0.1:1',
        harnessId: 'harness',
        adapterId: 'adapter',
        key: 'key',
        fake: { url: 'http://127.0.0.1:1' },
        label: 'Fake',
      } as AdapterConfig<Harness>)
      if (reportInstall) {
        helpers.report?.(['write adapter config', 'start adapter process'])
        helpers.warn?.('The harness is not ready')
        helpers.summary?.('Found the harness')
      }
    },
  }
}

describe('adapter CLI install', () => {
  it('writes the host record after a standalone install', async () => {
    const script = join(root, 'src', 'index.js')
    mkdirSync(join(root, 'src'), { recursive: true })
    writeFileSync(script, '')
    process.argv = [process.execPath, script, 'install']
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await runAdapterCli(definition(), ['install'])
    } finally {
      log.mockRestore()
    }

    const state = readAdapterRecords(
      { configDir: env.CLARA_CONFIG_DIR!, dataDir: env.CLARA_DATA_DIR! },
      ['fake']
    )
    expect(state.adapters.fake).toMatchObject({
      kind: 'fake',
      version: '0.1.0',
      path: join(root, 'src'),
      entry: 'index.js',
    })
    expect(state.adapters.fake?.pairedAt).toBeTruthy()
  })

  it('prints a summary and writes the full action log', async () => {
    const script = join(root, 'src', 'index.js')
    mkdirSync(join(root, 'src'), { recursive: true })
    writeFileSync(script, '')
    process.argv = [process.execPath, script, 'install']
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await runAdapterCli(definition(true), ['install'])
      const printed = log.mock.calls.map((call) => String(call[0])).join('\n')
      expect(printed).toContain('Clara Fake adapter 0.1.0')
      expect(printed).toContain('✓ Found the harness')
      expect(printed).not.toContain('start adapter process')
      expect(printed).toContain(`Details: ${installLogPath(adapterPaths('fake', env))}`)
    } finally {
      log.mockRestore()
      error.mockRestore()
    }

    const logPath = installLogPath(adapterPaths('fake', env))
    expect(existsSync(logPath)).toBe(true)
    expect(readFileSync(logPath, 'utf8')).toContain('start adapter process')
  })

  it('prunes old versions beside the active install with the default retention', async () => {
    const dataDir = env.CLARA_ADAPTER_DATA_DIR!
    const entries = ['0.1.0', '0.2.0', '0.3.0', '0.4.0', 'prompts', 'modes', 'telemetry']
    for (const entry of entries) mkdirSync(join(dataDir, entry), { recursive: true })
    writeFileSync(join(dataDir, 'state.json'), '{}')
    const script = join(dataDir, '0.4.0', 'index.js')
    writeFileSync(script, '')
    process.argv = [process.execPath, script, 'install']

    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await runAdapterCli(definition(false, '0.4.0'), ['install'])
    } finally {
      log.mockRestore()
    }

    const remaining = readdirSync(dataDir)
    expect(remaining).toContain('0.4.0')
    expect(remaining).toContain('0.3.0')
    expect(remaining).toContain('0.2.0')
    expect(remaining).not.toContain('0.1.0')
    for (const kept of ['prompts', 'modes', 'telemetry', 'state.json']) {
      expect(remaining, kept).toContain(kept)
    }
  })

  it('uses install.keepVersions from the shared Clara config', async () => {
    writeRegistryConfig(
      { ...defaultRegistryConfig(), install: { keepVersions: 2 } },
      { path: join(env.CLARA_CONFIG_DIR!, 'config.json') }
    )
    const dataDir = env.CLARA_ADAPTER_DATA_DIR!
    for (const entry of ['0.1.0', '0.2.0', '0.3.0', '0.4.0']) {
      mkdirSync(join(dataDir, entry), { recursive: true })
    }
    const script = join(dataDir, '0.4.0', 'index.js')
    writeFileSync(script, '')
    process.argv = [process.execPath, script, 'install']

    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await runAdapterCli(definition(false, '0.4.0'), ['install'])
    } finally {
      log.mockRestore()
    }

    const remaining = readdirSync(dataDir)
    expect(remaining).toContain('0.4.0')
    expect(remaining).toContain('0.3.0')
    expect(remaining).not.toContain('0.2.0')
    expect(remaining).not.toContain('0.1.0')
  })

  it('does not prune unrelated directories for a source-directory install', async () => {
    const dataDir = env.CLARA_ADAPTER_DATA_DIR!
    const versions = ['0.1.0', '0.2.0', '0.3.0', '0.4.0', 'prompts']
    for (const entry of versions) mkdirSync(join(dataDir, entry), { recursive: true })
    const script = join(root, 'src', 'index.js')
    mkdirSync(join(root, 'src'), { recursive: true })
    writeFileSync(script, '')
    process.argv = [process.execPath, script, 'install']

    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await runAdapterCli(definition(false, '0.4.0'), ['install'])
    } finally {
      log.mockRestore()
    }

    for (const entry of versions) {
      expect(existsSync(join(dataDir, entry)), entry).toBe(true)
    }
  })

  it('does not prune a version directory outside the adapter version root', async () => {
    const dataDir = env.CLARA_ADAPTER_DATA_DIR!
    mkdirSync(join(dataDir, '0.1.0'), { recursive: true })
    const otherRoot = join(root, 'other')
    for (const entry of ['0.1.0', '0.2.0', '0.4.0']) {
      mkdirSync(join(otherRoot, entry), { recursive: true })
    }
    const script = join(otherRoot, '0.4.0', 'index.js')
    writeFileSync(script, '')
    process.argv = [process.execPath, script, 'install']

    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await runAdapterCli(definition(false, '0.4.0'), ['install'])
    } finally {
      log.mockRestore()
    }

    expect(existsSync(join(otherRoot, '0.1.0'))).toBe(true)
    expect(existsSync(join(otherRoot, '0.2.0'))).toBe(true)
    expect(existsSync(join(dataDir, '0.1.0'))).toBe(true)
  })

  it('does not prune on a dry run or a failed install', async () => {
    const dataDir = env.CLARA_ADAPTER_DATA_DIR!
    const versions = ['0.1.0', '0.2.0', '0.3.0', '0.4.0']
    for (const entry of versions) mkdirSync(join(dataDir, entry), { recursive: true })
    const script = join(dataDir, '0.4.0', 'index.js')
    writeFileSync(script, '')
    process.argv = [process.execPath, script, 'install']

    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await runAdapterCli(definition(false, '0.4.0'), ['install', '--dry-run'])
      const failing = definition(false, '0.4.0')
      failing.install = async () => {
        throw new Error('pair failed')
      }
      await expect(runAdapterCli(failing, ['install'])).rejects.toThrow('pair failed')
    } finally {
      log.mockRestore()
      error.mockRestore()
    }

    for (const entry of versions) {
      expect(existsSync(join(dataDir, entry)), entry).toBe(true)
    }
  })

  it('removes the record on uninstall', async () => {
    const script = join(root, 'src', 'index.js')
    mkdirSync(join(root, 'src'), { recursive: true })
    writeFileSync(script, '')
    process.argv = [process.execPath, script, 'install']
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await runAdapterCli(definition(), ['install'])
      await runAdapterCli(definition(), ['uninstall'])
    } finally {
      log.mockRestore()
    }
    const state = readAdapterRecords(
      { configDir: env.CLARA_CONFIG_DIR!, dataDir: env.CLARA_DATA_DIR! },
      ['fake']
    )
    expect(state.adapters.fake).toBeUndefined()
  })
})
