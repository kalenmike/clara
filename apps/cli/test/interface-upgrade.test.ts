import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegistryCandidate, RegistrySet } from '@clara/registry'

const mocks = vi.hoisted(() => ({
  resolveInterfaceCandidate: vi.fn(),
  installInterfaceCandidate: vi.fn(),
}))

vi.mock('../src/release/interfaces.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/release/interfaces.ts')>()
  return {
    ...actual,
    resolveInterfaceCandidate: mocks.resolveInterfaceCandidate,
    installInterfaceCandidate: mocks.installInterfaceCandidate,
  }
})

import { runInterfacesCommand } from '../src/commands/interfaces.ts'
import { runDesktopCommand } from '../src/commands/desktop.ts'
import { readCliRegistryConfig, writeCliRegistryConfig } from '../src/registry/config.ts'
import { resolvePaths, type ClaraPaths } from '../src/paths.ts'

const DEV_URL = 'http://127.0.0.1:8799/v1'
const saved = {
  config: process.env.CLARA_CONFIG_DIR,
  data: process.env.CLARA_DATA_DIR,
  cache: process.env.CLARA_CACHE_DIR,
}
let dir: string
let paths: ClaraPaths
const fakeRegistrySet = {
  sourceIds: ['official', 'dev'],
  disabledSourceIds: [],
} as unknown as RegistrySet

function configureDev(): void {
  const config = readCliRegistryConfig()
  config.registries.dev = {
    url: DEV_URL,
    priority: 1000,
    trusted: true,
    enabled: true,
    publicKey: 'dev-key',
  }
  writeCliRegistryConfig(config)
}

function candidate(
  kind: 'desktop' | 'tui',
  version: string,
  source = 'official',
  sourceUrl = 'https://registry.example.test/v1'
): RegistryCandidate {
  const artifact = {
    url: `${sourceUrl}/interfaces/${kind}/${version}/artifact`,
    sha256: 'a'.repeat(64),
    size: 1,
  }
  return {
    source,
    provider: 'clara',
    section: 'interfaces',
    product: kind,
    version,
    priority: 100,
    trusted: true,
    signed: true,
    stale: false,
    fromCache: false,
    sourceUrl,
    package: {
      schemaVersion: 1,
      section: 'interfaces',
      provider: 'clara',
      product: kind,
      name: kind === 'desktop' ? 'Clara Desktop' : 'Clara Terminal',
      latest: version,
      versions: {},
    },
    manifest: {
      schemaVersion: 1,
      section: 'interfaces',
      provider: 'clara',
      product: kind,
      version,
      artifacts: {},
    },
    manifestUrl: `${sourceUrl}/interfaces/${kind}/${version}.json`,
    artifacts: {},
    artifact,
    target: 'linux-x64',
    themes: [],
    plugins: [],
    matchedPlugins: [],
    selected: true,
  }
}

function resolve(kind: 'desktop' | 'tui', value: RegistryCandidate): void {
  mocks.resolveInterfaceCandidate.mockResolvedValue({
    kind,
    candidate: value,
    set: fakeRegistrySet,
    platform: 'linux-x64',
  })
}

function writeDesktop(version: string): void {
  mkdirSync(paths.configDir, { recursive: true })
  mkdirSync(paths.dataDir, { recursive: true })
  const path = join(paths.dataDir, 'clara-desktop', version)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, 'desktop')
  writeFileSync(
    join(paths.configDir, 'desktop.json'),
    JSON.stringify({
      schemaVersion: 1,
      version,
      platform: 'linux-x64',
      installedAt: '2026-01-01T00:00:00.000Z',
      path,
      type: 'appimage',
    })
  )
}

function writeTui(version: string): void {
  mkdirSync(paths.configDir, { recursive: true })
  writeFileSync(
    join(paths.configDir, 'tui.json'),
    JSON.stringify({
      schemaVersion: 1,
      version,
      platform: 'linux-x64',
      installedAt: '2026-01-01T00:00:00.000Z',
      path: join(paths.dataDir, 'tui', version),
      link: join(paths.dataDir, 'clara-tui'),
    })
  )
}

function captureConsole(): {
  logs: string[]
  errors: string[]
  writes: () => string
  restore: () => void
} {
  const logs: string[] = []
  const errors: string[] = []
  const writes: string[] = []
  const log = vi.spyOn(console, 'log').mockImplementation((...parts) => {
    logs.push(parts.map(String).join(' '))
  })
  const error = vi.spyOn(console, 'error').mockImplementation((...parts) => {
    errors.push(parts.map(String).join(' '))
  })
  const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    writes.push(String(chunk))
    return true
  })
  return {
    logs,
    errors,
    writes: () => writes.join(''),
    restore: () => {
      log.mockRestore()
      error.mockRestore()
      write.mockRestore()
    },
  }
}

beforeEach(() => {
  process.env.CLARA_HOST_ACTION_LOCAL = '1'
  dir = mkdtempSync(join(tmpdir(), 'clara-interface-upgrade-'))
  process.env.CLARA_CONFIG_DIR = join(dir, 'config')
  process.env.CLARA_DATA_DIR = join(dir, 'data')
  process.env.CLARA_CACHE_DIR = join(dir, 'cache')
  paths = resolvePaths()
  vi.clearAllMocks()
  mocks.installInterfaceCandidate.mockResolvedValue({
    version: '2.0.0',
    path: '/data/tui/2.0.0',
  })
})

afterEach(() => {
  delete process.env.CLARA_HOST_ACTION_LOCAL
  rmSync(dir, { recursive: true, force: true })
  restore('CLARA_CONFIG_DIR', saved.config)
  restore('CLARA_DATA_DIR', saved.data)
  restore('CLARA_CACHE_DIR', saved.cache)
})

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

describe('clara interfaces upgrade', () => {
  it('errors when desktop is not installed', async () => {
    const output = captureConsole()
    let code: number
    try {
      code = await runInterfacesCommand(['desktop', 'upgrade'])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    expect(output.errors.join('\n')).toContain('Clara Desktop is not installed.')
    expect(output.errors.join('\n')).toContain('clara interfaces desktop install')
    expect(mocks.resolveInterfaceCandidate).not.toHaveBeenCalled()
    expect(mocks.installInterfaceCandidate).not.toHaveBeenCalled()
  })

  it('errors in JSON when the terminal interface is not installed', async () => {
    const output = captureConsole()
    let code: number
    try {
      code = await runInterfacesCommand(['tui', 'upgrade', '--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    expect(JSON.parse(output.logs.join('\n'))).toEqual({
      schemaVersion: 1,
      error: 'Clara Terminal is not installed. Run `clara interfaces tui install`.',
    })
    expect(mocks.resolveInterfaceCandidate).not.toHaveBeenCalled()
  })

  it('reports an up-to-date desktop install without downloading', async () => {
    writeDesktop('1.0.0')
    resolve('desktop', candidate('desktop', '1.0.0'))
    const output = captureConsole()
    let code: number
    try {
      code = await runInterfacesCommand(['desktop', 'upgrade'])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(output.logs.join('\n')).toContain('Clara Desktop 1.0.0 is up to date.')
    expect(mocks.resolveInterfaceCandidate).toHaveBeenCalledWith(
      'desktop',
      expect.objectContaining({ set: expect.anything() })
    )
    expect(mocks.installInterfaceCandidate).not.toHaveBeenCalled()
  })

  it('reports an up-to-date terminal install as JSON', async () => {
    writeTui('1.0.0')
    resolve('tui', candidate('tui', '1.0.0'))
    const output = captureConsole()
    let code: number
    try {
      code = await runInterfacesCommand(['tui', 'upgrade', '--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(JSON.parse(output.logs.join('\n'))).toMatchObject({
      schemaVersion: 1,
      kind: 'interface',
      name: 'tui',
      installed: '1.0.0',
      latest: '1.0.0',
      available: false,
      status: 'up-to-date',
    })
    expect(mocks.installInterfaceCandidate).not.toHaveBeenCalled()
  })

  it('upgrades desktop from the selected registry and prints JSON', async () => {
    writeDesktop('1.0.0')
    configureDev()
    const next = candidate('desktop', '2.0.0', 'dev', DEV_URL)
    resolve('desktop', next)
    mocks.installInterfaceCandidate.mockResolvedValue({
      version: '2.0.0',
      path: '/data/desktop/2.0.0',
    })
    const output = captureConsole()
    let code: number
    try {
      code = await runInterfacesCommand([
        'desktop',
        'upgrade',
        '--registry',
        'dev',
        '--bin-dir',
        '/tmp/custom-bin',
        '--json',
      ])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.resolveInterfaceCandidate).toHaveBeenCalledWith(
      'desktop',
      expect.objectContaining({ registryId: 'dev', set: expect.anything() })
    )
    expect(mocks.installInterfaceCandidate).toHaveBeenCalledWith('desktop', next, {
      binDir: '/tmp/custom-bin',
    })
    expect(JSON.parse(output.logs.join('\n'))).toMatchObject({
      schemaVersion: 1,
      kind: 'interface',
      name: 'desktop',
      installed: '1.0.0',
      latest: '2.0.0',
      available: true,
      source: 'dev',
      sourceUrl: DEV_URL,
      status: 'upgraded',
      from: '1.0.0',
      to: '2.0.0',
      path: '/data/desktop/2.0.0',
    })
  })

  it('upgrades terminal from a one-off base URL and reports human output', async () => {
    writeTui('1.0.0')
    const next = candidate('tui', '2.0.0', 'override', 'https://mirror.test/v1')
    resolve('tui', next)
    mocks.installInterfaceCandidate.mockResolvedValue({
      version: '2.0.0',
      path: '/data/tui/2.0.0',
    })
    const output = captureConsole()
    let code: number
    try {
      code = await runInterfacesCommand(['tui', 'upgrade', '--base-url', 'https://mirror.test/v1'])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.resolveInterfaceCandidate).toHaveBeenCalledWith(
      'tui',
      expect.objectContaining({ baseUrl: 'https://mirror.test/v1' })
    )
    expect(mocks.resolveInterfaceCandidate).toHaveBeenCalledWith(
      'tui',
      expect.not.objectContaining({ registryId: expect.anything() })
    )
    expect(mocks.installInterfaceCandidate).toHaveBeenCalledWith(
      'tui',
      next,
      expect.objectContaining({
        binDir: expect.any(String),
        onProgress: expect.any(Function),
        log: expect.any(Function),
      })
    )
    expect(output.writes()).toContain('Upgraded Clara Terminal to 2.0.0.')
    expect(output.logs.join('\n')).toContain('/data/tui/2.0.0')
    expect(output.errors).toEqual([])
  })

  it('rejects combining --base-url with --registry', async () => {
    writeDesktop('1.0.0')
    const output = captureConsole()
    let code: number
    try {
      code = await runInterfacesCommand([
        'desktop',
        'upgrade',
        '--base-url',
        'https://mirror.test/v1',
        '--registry',
        'official',
        '--json',
      ])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    expect(JSON.parse(output.logs.join('\n'))).toEqual({
      schemaVersion: 1,
      error: '--base-url and --registry cannot be combined.',
    })
    expect(mocks.resolveInterfaceCandidate).not.toHaveBeenCalled()
    expect(mocks.installInterfaceCandidate).not.toHaveBeenCalled()
  })

  it('reports an install failure in JSON and exits non-zero', async () => {
    writeDesktop('1.0.0')
    resolve('desktop', candidate('desktop', '2.0.0'))
    mocks.installInterfaceCandidate.mockRejectedValue(new Error('download failed'))
    const output = captureConsole()
    let code: number
    try {
      code = await runInterfacesCommand(['desktop', 'upgrade', '--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    expect(JSON.parse(output.logs.join('\n'))).toEqual({
      schemaVersion: 1,
      error: 'download failed',
    })
  })

  it('does not downgrade desktop by default and reports the older active latest', async () => {
    writeDesktop('2.0.0')
    resolve('desktop', candidate('desktop', '1.0.0'))

    const output = captureConsole()
    let code: number
    try {
      code = await runInterfacesCommand(['desktop', 'upgrade'])
    } finally {
      output.restore()
    }
    expect(code).toBe(0)
    expect(mocks.installInterfaceCandidate).not.toHaveBeenCalled()
    const logs = output.logs.join('\n')
    expect(logs).toContain('desktop is installed at 2.0.0')
    expect(logs).toContain('active registry latest is 1.0.0')
    expect(logs).toContain('clara interfaces desktop upgrade --allow-downgrade')
    expect(logs).not.toContain('is up to date.')

    const jsonOutput = captureConsole()
    try {
      code = await runInterfacesCommand(['desktop', 'upgrade', '--json'])
    } finally {
      jsonOutput.restore()
    }
    expect(code).toBe(0)
    expect(JSON.parse(jsonOutput.logs.join('\n'))).toMatchObject({
      schemaVersion: 1,
      kind: 'interface',
      name: 'desktop',
      installed: '2.0.0',
      latest: '1.0.0',
      available: false,
      downgrade: true,
      status: 'skipped',
    })
    expect(mocks.installInterfaceCandidate).not.toHaveBeenCalled()
  })

  it('requires --yes for an interface downgrade outside a TTY', async () => {
    writeDesktop('2.0.0')
    resolve('desktop', candidate('desktop', '1.0.0'))
    const output = captureConsole()
    let code: number
    try {
      code = await runInterfacesCommand(['desktop', 'upgrade', '--allow-downgrade', '--json'])
    } finally {
      output.restore()
    }
    expect(code).toBe(1)
    expect(mocks.installInterfaceCandidate).not.toHaveBeenCalled()
    expect(JSON.parse(output.logs.join('\n'))).toMatchObject({
      schemaVersion: 1,
      status: 'confirmation-required',
      error: expect.stringContaining('--yes'),
    })
  })

  it('applies an interface downgrade with --allow-downgrade --yes and reports downgraded', async () => {
    writeDesktop('2.0.0')
    const older = candidate('desktop', '1.0.0')
    resolve('desktop', older)
    mocks.installInterfaceCandidate.mockResolvedValue({
      version: '1.0.0',
      path: '/data/desktop/1.0.0',
    })

    const human = captureConsole()
    let code: number
    try {
      code = await runInterfacesCommand(['desktop', 'upgrade', '--allow-downgrade', '--yes'])
    } finally {
      human.restore()
    }
    expect(code).toBe(0)
    expect(mocks.installInterfaceCandidate).toHaveBeenCalledWith('desktop', older, {
      binDir: expect.any(String),
      onProgress: expect.any(Function),
      log: expect.any(Function),
    })
    expect(human.writes()).toContain('Downgraded Clara Desktop to 1.0.0.')

    const output = captureConsole()
    try {
      code = await runInterfacesCommand([
        'desktop',
        'upgrade',
        '--allow-downgrade',
        '--yes',
        '--json',
      ])
    } finally {
      output.restore()
    }
    expect(code).toBe(0)
    expect(JSON.parse(output.logs.join('\n'))).toMatchObject({
      schemaVersion: 1,
      kind: 'interface',
      name: 'desktop',
      installed: '2.0.0',
      latest: '1.0.0',
      available: false,
      downgrade: true,
      status: 'downgraded',
      from: '2.0.0',
      to: '1.0.0',
    })
  })

  it('rejects --version and route-level invocations of upgrade', async () => {
    await expect(runDesktopCommand(['upgrade', '--version', '1.0.0'])).rejects.toThrow(
      'upgrade installs the latest published version; use install --version to pin one.'
    )
  })
})
