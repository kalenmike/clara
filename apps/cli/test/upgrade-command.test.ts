import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegistryCandidate, RegistrySet } from '@clara/registry'

const mocks = vi.hoisted(() => ({
  collectUpgradePlan: vi.fn(),
  installInterfaceCandidate: vi.fn(),
  upgradeAdapter: vi.fn(),
  liveState: vi.fn(),
}))

vi.mock('../src/upgrades/plan.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/upgrades/plan.ts')>()
  return { ...actual, collectUpgradePlan: mocks.collectUpgradePlan }
})

vi.mock('../src/release/interfaces.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/release/interfaces.ts')>()
  return { ...actual, installInterfaceCandidate: mocks.installInterfaceCandidate }
})

vi.mock('../src/adapters/install.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/adapters/install.ts')>()
  return { ...actual, upgradeAdapter: mocks.upgradeAdapter }
})

vi.mock('../src/service/lifecycle.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/service/lifecycle.ts')>()
  return { ...actual, liveState: mocks.liveState }
})

vi.mock('../src/self.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/self.ts')>()
  return { ...actual, isCompiled: () => true }
})

import { runUpgradeCommand } from '../src/commands/upgrade.ts'
import { readComposition, setAdapterIntent } from '../src/lifecycle/composition.ts'
import { resolvePaths } from '../src/paths.ts'

const saved = {
  config: process.env.CLARA_CONFIG_DIR,
  data: process.env.CLARA_DATA_DIR,
  cache: process.env.CLARA_CACHE_DIR,
}
let dir: string
const fakeRegistrySet = {
  sourceIds: ['official'],
  disabledSourceIds: [],
} as unknown as RegistrySet

function candidate(
  section: RegistryCandidate['section'],
  product: string,
  version: string
): RegistryCandidate {
  const artifact = {
    url: `https://example.test/${product}.tar.gz`,
    sha256: 'a'.repeat(64),
    size: 1,
  }
  const provider = section === 'core' ? {} : { provider: 'clara' }
  return {
    source: 'official',
    ...provider,
    section,
    product,
    version,
    priority: 100,
    trusted: true,
    signed: true,
    stale: false,
    fromCache: false,
    sourceUrl: 'https://example.test/v1',
    package: {
      schemaVersion: 1,
      section,
      ...provider,
      product,
      name: product,
      latest: version,
      versions: {},
    },
    manifest: {
      schemaVersion: 1,
      section,
      ...provider,
      product,
      version,
      artifacts: {},
    },
    manifestUrl: `https://example.test/${product}/${version}.json`,
    artifacts: {},
    artifact,
    target: 'linux-x64',
    themes: [],
    plugins: [],
    matchedPlugins: [],
    selected: true,
  }
}

function interfaceEntry(
  kind: 'desktop' | 'tui',
  version = '2.0.0',
  available = true,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  const value = candidate('interfaces', kind, version)
  return {
    kind: 'interface',
    name: kind,
    installed: '1.0.0',
    latest: version,
    available,
    source: value.source,
    sourceUrl: value.sourceUrl,
    candidate: value,
    interfaceKind: kind,
    ...overrides,
  }
}

function adapterEntry(
  version = '2.0.0',
  available = true,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  const value = candidate('adapters', 'opencode', version)
  return {
    kind: 'adapter',
    name: 'opencode',
    installed: '1.0.0',
    latest: version,
    available,
    source: value.source,
    sourceUrl: value.sourceUrl,
    candidate: value,
    ...overrides,
  }
}

function upToDateCore(): Record<string, unknown> {
  return {
    kind: 'core',
    name: 'clara',
    installed: '1.0.0',
    latest: '1.0.0',
    available: false,
    source: 'official',
    sourceUrl: 'https://example.test/v1',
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
  dir = mkdtempSync(join(tmpdir(), 'clara-upgrade-command-'))
  process.env.CLARA_CONFIG_DIR = join(dir, 'config')
  process.env.CLARA_DATA_DIR = join(dir, 'data')
  process.env.CLARA_CACHE_DIR = join(dir, 'cache')
  vi.clearAllMocks()
  mocks.liveState.mockReturnValue(undefined)
  mocks.collectUpgradePlan.mockResolvedValue({ entries: [], set: fakeRegistrySet })
  mocks.installInterfaceCandidate.mockResolvedValue({
    version: '2.0.0',
    path: '/opt/clara-desktop',
  })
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

describe('clara upgrade', () => {
  it('upgrades newer interfaces and adapters and skips current components', async () => {
    const desktop = interfaceEntry('desktop')
    const opencode = adapterEntry()
    mocks.collectUpgradePlan.mockResolvedValue({
      entries: [upToDateCore(), desktop, opencode],
      set: fakeRegistrySet,
    })
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand(['--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.installInterfaceCandidate).toHaveBeenCalledWith(
      'desktop',
      desktop.candidate,
      expect.objectContaining({ binDir: expect.any(String) })
    )
    expect(mocks.upgradeAdapter).toHaveBeenCalledWith(
      'opencode',
      expect.objectContaining({
        registry: fakeRegistrySet,
        paths: expect.anything(),
        captureOutput: true,
        disableLoginService: expect.any(Function),
      }),
      { candidate: opencode.candidate, start: false }
    )
    expect(readComposition(resolvePaths()).adapters.opencode).toBe(false)
    const report = JSON.parse(output.logs.join('\n')) as {
      schemaVersion: number
      allUpToDate: boolean
      reports: Array<Record<string, unknown>>
    }
    expect(report.schemaVersion).toBe(1)
    expect(report.allUpToDate).toBe(false)
    expect(report.reports).toEqual([
      expect.objectContaining({ kind: 'core', status: 'up-to-date' }),
      expect.objectContaining({
        kind: 'interface',
        name: 'desktop',
        status: 'upgraded',
        from: '1.0.0',
        to: '2.0.0',
      }),
      expect.objectContaining({
        kind: 'adapter',
        name: 'opencode',
        status: 'upgraded',
        from: '1.0.0',
        to: '2.0.0',
      }),
    ])
    expect(output.errors).toEqual([])
  })

  it('starts an upgraded adapter only when the composition desires it', async () => {
    const opencode = adapterEntry()
    const claude = { ...adapterEntry(), name: 'claude' }
    mocks.collectUpgradePlan.mockResolvedValue({
      entries: [upToDateCore(), opencode, claude],
      set: fakeRegistrySet,
    })
    setAdapterIntent(resolvePaths(), 'opencode', true)
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand(['--json'])
    } finally {
      output.restore()
    }
    expect(code).toBe(0)
    expect(mocks.upgradeAdapter).toHaveBeenCalledWith(
      'opencode',
      expect.anything(),
      expect.objectContaining({ start: true })
    )
    expect(mocks.upgradeAdapter).toHaveBeenCalledWith(
      'claude',
      expect.anything(),
      expect.objectContaining({ start: false })
    )
    expect(readComposition(resolvePaths()).adapters).toMatchObject({
      opencode: true,
      claude: false,
    })
  })

  it('names only the adapters with issues in a footer', async () => {
    const pi = { ...adapterEntry(), name: 'pi' }
    const claude = { ...adapterEntry(), name: 'claude' }
    const plan = { entries: [adapterEntry(), pi, claude], set: fakeRegistrySet }
    mocks.collectUpgradePlan.mockResolvedValue(plan)
    mocks.upgradeAdapter.mockImplementation(async (kind: string) => ({
      kind,
      from: '1.0.0',
      to: '2.0.0',
      changed: true,
      ...(kind === 'opencode' ? { warnings: ['secret detail'] } : {}),
      ...(kind === 'pi' ? { startError: 'port in use' } : {}),
    }))
    const text = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand([])
    } finally {
      text.restore()
    }
    expect(code).toBe(0)
    const footer = text.logs.join('\n').split('Some adapters reported issues.')[1]
    expect(footer).toContain(join('adapters', 'opencode', 'install.log'))
    expect(footer).toContain('did not start; run `clara adapters log pi`')
    expect(footer).not.toContain('claude')
    expect(text.logs.join('\n')).not.toContain('secret detail')

    const output = captureConsole()
    try {
      await runUpgradeCommand(['--json'])
    } finally {
      output.restore()
    }
    expect(JSON.parse(output.logs.join('\n')).reports).toEqual([
      expect.objectContaining({ name: 'opencode', warnings: ['secret detail'] }),
      expect.objectContaining({ name: 'pi', startError: 'port in use' }),
      expect.not.objectContaining({ warnings: expect.anything() }),
    ])
  })

  it('prints All up to date and applies nothing when every component is current', async () => {
    mocks.collectUpgradePlan.mockResolvedValue({
      entries: [
        upToDateCore(),
        interfaceEntry('desktop', '1.0.0', false),
        adapterEntry('1.0.0', false),
      ],
      set: fakeRegistrySet,
    })
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand([])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.installInterfaceCandidate).not.toHaveBeenCalled()
    expect(mocks.upgradeAdapter).not.toHaveBeenCalled()
    expect(output.logs.join('\n')).toContain('All up to date.')
    expect(output.errors).toEqual([])
  })

  it('skips container adapters with a warning and exits zero', async () => {
    mocks.collectUpgradePlan.mockResolvedValue({
      entries: [
        upToDateCore(),
        adapterEntry('1.0.0', false, {
          latest: undefined,
          candidate: undefined,
          note:
            'The opencode adapter runs in container clara-adapter-opencode. ' +
            'Rebuild and recreate the container to upgrade it.',
        }),
      ],
      set: fakeRegistrySet,
    })
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand([])
    } finally {
      output.restore()
    }

    expect(code).toBe(0)
    expect(mocks.upgradeAdapter).not.toHaveBeenCalled()
    const logs = output.logs.join('\n')
    expect(logs).toContain('adapter opencode: The opencode adapter runs in container')
    expect(logs).toContain('skipped')
    expect(output.errors).toEqual([])
  })

  it('reports component check and apply failures in JSON and exits non-zero', async () => {
    mocks.collectUpgradePlan.mockResolvedValue({
      entries: [
        upToDateCore(),
        { ...interfaceEntry('tui', '1.0.0', false), error: 'tui check failed' },
        adapterEntry(),
      ],
      set: fakeRegistrySet,
    })
    mocks.upgradeAdapter.mockRejectedValue(new Error('adapter install failed'))
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand(['--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    const report = JSON.parse(output.logs.join('\n')) as {
      allUpToDate: boolean
      reports: Array<Record<string, unknown>>
    }
    expect(report.allUpToDate).toBe(false)
    expect(report.reports[1]).toMatchObject({
      kind: 'interface',
      name: 'tui',
      status: 'failed',
      error: 'tui check failed',
    })
    expect(report.reports[2]).toMatchObject({
      kind: 'adapter',
      name: 'opencode',
      status: 'failed',
      from: '1.0.0',
      to: '2.0.0',
      error: 'adapter install failed',
    })
  })

  it('skips lower active candidates by default and reports drift without claiming up to date', async () => {
    const desktop = interfaceEntry('desktop', '1.0.0', false, {
      installed: '2.0.0',
      downgrade: true,
    })
    const opencode = adapterEntry('1.0.0', false, {
      installed: '2.0.0',
      downgrade: true,
    })
    mocks.collectUpgradePlan.mockResolvedValue({
      entries: [upToDateCore(), desktop, opencode],
      set: fakeRegistrySet,
    })

    const text = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand([])
    } finally {
      text.restore()
    }
    expect(code).toBe(0)
    expect(mocks.installInterfaceCandidate).not.toHaveBeenCalled()
    expect(mocks.upgradeAdapter).not.toHaveBeenCalled()
    const logs = text.logs.join('\n')
    expect(logs).toContain('skipped')
    expect(logs).toContain('clara upgrade --allow-downgrade')
    expect(logs).not.toContain('All up to date.')

    const output = captureConsole()
    try {
      code = await runUpgradeCommand(['--json'])
    } finally {
      output.restore()
    }
    expect(code).toBe(0)
    const report = JSON.parse(output.logs.join('\n')) as {
      allUpToDate: boolean
      reports: Array<Record<string, unknown>>
    }
    expect(report.allUpToDate).toBe(false)
    expect(report.reports).toEqual([
      expect.objectContaining({ kind: 'core', status: 'up-to-date' }),
      expect.objectContaining({
        kind: 'interface',
        name: 'desktop',
        status: 'skipped',
        downgrade: true,
        installed: '2.0.0',
        latest: '1.0.0',
      }),
      expect.objectContaining({
        kind: 'adapter',
        name: 'opencode',
        status: 'skipped',
        downgrade: true,
        installed: '2.0.0',
        latest: '1.0.0',
      }),
    ])
  })

  it('fails safely when --allow-downgrade runs without --yes outside a TTY', async () => {
    const desktop = interfaceEntry('desktop', '1.0.0', false, {
      installed: '2.0.0',
      downgrade: true,
    })
    const opencode = adapterEntry('1.5.0', false, {
      installed: '2.0.0',
      downgrade: true,
    })
    mocks.collectUpgradePlan.mockResolvedValue({
      entries: [upToDateCore(), desktop, opencode],
      set: fakeRegistrySet,
    })

    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand(['--allow-downgrade', '--json'])
    } finally {
      output.restore()
    }
    expect(code).toBe(1)
    expect(mocks.installInterfaceCandidate).not.toHaveBeenCalled()
    expect(mocks.upgradeAdapter).not.toHaveBeenCalled()
    const report = JSON.parse(output.logs.join('\n')) as {
      schemaVersion: number
      status: string
      error: string
      downgrades: Array<Record<string, unknown>>
    }
    expect(report).toMatchObject({
      schemaVersion: 1,
      status: 'confirmation-required',
      error: expect.stringContaining('--yes'),
    })
    expect(report.downgrades).toHaveLength(2)
    expect(report.downgrades[0]).toMatchObject({ downgrade: true, installed: '2.0.0' })

    const text = captureConsole()
    try {
      code = await runUpgradeCommand(['--allow-downgrade'])
    } finally {
      text.restore()
    }
    expect(code).toBe(1)
    expect(mocks.installInterfaceCandidate).not.toHaveBeenCalled()
    expect(mocks.upgradeAdapter).not.toHaveBeenCalled()
    expect(text.errors.join('\n')).toContain('--yes')
  })

  it('applies downgrades with --allow-downgrade --yes and reports downgraded', async () => {
    const desktop = interfaceEntry('desktop', '1.0.0', false, {
      installed: '2.0.0',
      downgrade: true,
    })
    const opencode = adapterEntry('1.0.0', false, {
      installed: '2.0.0',
      downgrade: true,
    })
    mocks.collectUpgradePlan.mockResolvedValue({
      entries: [upToDateCore(), desktop, opencode],
      set: fakeRegistrySet,
    })
    mocks.installInterfaceCandidate.mockResolvedValue({
      version: '1.0.0',
      path: '/opt/clara-desktop/1.0.0',
    })
    mocks.upgradeAdapter.mockResolvedValue({
      kind: 'opencode',
      from: '2.0.0',
      to: '1.0.0',
      changed: true,
      downgraded: true,
    })

    const human = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand(['--allow-downgrade', '--yes'])
    } finally {
      human.restore()
    }
    expect(code).toBe(0)
    expect(mocks.installInterfaceCandidate).toHaveBeenCalledWith(
      'desktop',
      desktop.candidate,
      expect.objectContaining({ binDir: expect.any(String) })
    )
    expect(mocks.upgradeAdapter).toHaveBeenCalledWith(
      'opencode',
      expect.objectContaining({ registry: fakeRegistrySet }),
      {
        candidate: opencode.candidate,
        allowDowngrade: true,
        start: false,
      }
    )
    expect(human.logs.join('\n')).toContain('downgraded')
    expect(human.logs.join('\n')).not.toContain('All up to date.')

    const output = captureConsole()
    try {
      code = await runUpgradeCommand(['--allow-downgrade', '--yes', '--json'])
    } finally {
      output.restore()
    }
    expect(code).toBe(0)
    const report = JSON.parse(output.logs.join('\n')) as {
      allUpToDate: boolean
      reports: Array<Record<string, unknown>>
    }
    expect(report.allUpToDate).toBe(false)
    expect(report.reports).toEqual([
      expect.objectContaining({ kind: 'core', status: 'up-to-date' }),
      expect.objectContaining({
        kind: 'interface',
        name: 'desktop',
        status: 'downgraded',
        downgrade: true,
        from: '2.0.0',
        to: '1.0.0',
      }),
      expect.objectContaining({
        kind: 'adapter',
        name: 'opencode',
        status: 'downgraded',
        downgrade: true,
        from: '2.0.0',
        to: '1.0.0',
      }),
    ])
  })

  it('reports a plan failure in JSON and exits non-zero', async () => {
    mocks.collectUpgradePlan.mockRejectedValue(new Error('registry unavailable'))
    const output = captureConsole()
    let code: number
    try {
      code = await runUpgradeCommand(['--json'])
    } finally {
      output.restore()
    }

    expect(code).toBe(1)
    expect(JSON.parse(output.logs.join('\n'))).toEqual({
      schemaVersion: 1,
      error: 'registry unavailable',
    })
  })

  it('rejects removed, unsupported, and conflicting options', async () => {
    await expect(runUpgradeCommand(['--check'])).rejects.toThrow(
      /`clara upgrade --check` was removed; run `clara update` to check/
    )
    await expect(runUpgradeCommand(['extra'])).rejects.toThrow('usage: clara upgrade')
    await expect(runUpgradeCommand(['--rollback', '--registry', 'dev'])).rejects.toThrow(
      '--rollback cannot be combined'
    )
    await expect(
      runUpgradeCommand(['--file', 'archive.tar.gz', '--version', '0.2.0', '--registry', 'dev'])
    ).rejects.toThrow('--file cannot be combined with --registry')
    await expect(runUpgradeCommand(['--file', 'archive.tar.gz'])).rejects.toThrow(
      '--file needs --version'
    )
    await expect(runUpgradeCommand(['--version', '0.2.0'])).rejects.toThrow(
      '--version needs --file'
    )
    await expect(runUpgradeCommand(['--unknown'])).rejects.toThrow('unknown option: --unknown')
    expect(mocks.collectUpgradePlan).not.toHaveBeenCalled()
  })
})
